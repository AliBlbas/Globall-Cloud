-- Disposable, empty PostgreSQL only. No Supabase account or network required.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() !~ '^gc_work_test[0-9]*$' or inet_server_addr() is not null
    then raise exception 'Use an empty local gc_work_test database via a Unix socket'; end if;
end $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema fixture;
create function fixture.id(n int) returns uuid language sql immutable as
  $$select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
create function fixture.verify(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL %',label;end if;
  raise notice 'PASS %',label;
end;
$$;
create table public.customer_directory(id uuid primary key,auth_user_id uuid,is_active boolean);
create table public.customer_notifications(id uuid primary key,customer_user_id uuid not null,shipment_id text,kind text,
  title text,body text,event_key text,action_url text,read_at timestamptz,created_at timestamptz not null);
create index notices_by_user on public.customer_notifications(customer_user_id,created_at desc);
create table public.warehouse_receipts(id uuid primary key,directory_customer_id uuid,location text,source_warehouse text,warehouse text);
create table public.cargo_load_items(id uuid primary key,directory_customer_id uuid);
create table public.cargo_parcels(id uuid primary key,directory_customer_id uuid,item_id uuid);
grant select on all tables in schema public to service_role;
grant update(read_at) on public.customer_notifications to service_role;
grant update(is_active) on public.customer_directory to service_role;
grant usage on schema fixture to service_role;
set search_path=public,fixture;
insert into customer_directory values (id(101),id(201),true),(id(102),id(202),true),(id(103),id(203),false);
insert into cargo_load_items values(id(501),id(101)),(id(502),id(102));
insert into cargo_parcels values(id(701),id(101),id(501)),(id(702),id(102),id(501));
insert into warehouse_receipts values
  (id(401),id(101),'',' United   Arab Emirates ','uae'),(id(402),id(101),'هەولێر','uae','dubai'),(id(403),id(102),'Dubai','','uae');
insert into customer_notifications(id,customer_user_id,kind,title,body,event_key,read_at,created_at)
select id(i),id(201),
  case when i=1 then 'warehouse_received' when i between 57 and 64 then 'cargo_dubai_received'
       when i=65 then 'cargo_payment' else 'account' end,
  'Entry '||i,'Demo content '||i,
  case when i=1 then 'warehouse_received:'||id(401)
       when i=64 then 'cargo:'||id(501)||':dubai:1'
       when i=63 then 'cargo:'||id(502)||':erbil'
       when i=62 then 'cargo:'||id(701)||':packed'
       when i=61 then 'cargo:'||id(702)||':packed'
       when i=60 then 'cargo:'||id(503)||':erbil'
       when i=59 then 'cargo:unknown:id'
       when i=58 then 'cargo:'||id(501)||':delivered'
       when i=57 then 'cargo:'||id(502)||':delivered'
       else null end,
  case when i in (21,22) then now() end,
  '2026-01-01 00:00+00'::timestamptz + (i/9)*interval '1 minute'
from generate_series(1,65) i;
insert into customer_notifications(id,customer_user_id,kind,event_key,created_at) values
 (id(66),id(202),'shipment_status',null,now()),
 (id(67),id(201),'warehouse_received','warehouse_received:'||id(402),now()),
 (id(68),id(201),'warehouse_received','warehouse_received:'||id(403),now()),
 (id(69),id(201),'warehouse_received','warehouse_received:'||id(999),now()),
 (id(70),id(201),'warehouse_received',null,now()),
 (id(71),id(201),'email','warehouse_received:'||id(402),now());
\ir ../supabase/migrations/20261226092911_customer_notification_inbox.sql
select verify(not has_function_privilege('anon','gc_customer_inbox_v1(uuid,uuid,text,uuid,uuid[])','execute')
  and not has_function_privilege('authenticated','gc_customer_inbox_v1(uuid,uuid,text,uuid,uuid[])','execute'),'no direct portal or anonymous grant');
select verify(not (select prosecdef from pg_proc where oid='gc_customer_inbox_v1(uuid,uuid,text,uuid,uuid[])'::regprocedure),'no elevated rights');
set local role service_role;
do $$
declare
  first_page jsonb; second_page jsonb; last_page jsonb; cargo jsonb; ack jsonb; sent timestamptz;
  ids uuid[]; message text; sample record;
begin
  first_page:=gc_customer_inbox_v1(id(201),id(101));
  perform verify(first_page @> '{"total":65,"unread":63,"cargo":9,"more":true}', 'counters include older pages and exclude hidden receipts, other users and payments from cargo');
  perform verify(jsonb_array_length(first_page->'items')=30,'bounded first page');
  perform verify(first_page#>>'{items,0,id}'=id(65)::text and first_page#>>'{items,29,id}'=id(36)::text,'equal times have a stable ID order');
  perform verify(first_page#>>'{items,1,cargo_id}'=id(501)::text,'owned cargo opens directly');
  perform verify(first_page#>>'{items,3,cargo_id}'=id(501)::text,'packed event resolves to the right line');
  perform verify(first_page#>>'{items,3,event_key}'='cargo:'||id(501)||':view','older clients open the same line, without a parcel ID');
  perform verify((select count(*) from jsonb_array_elements(first_page->'items') r where r->>'archived'='true')=5,'absent, malformed and reassigned lines remain as archived notices');
  perform verify(not exists(select from jsonb_array_elements(first_page->'items') r where r->>'archived'='true'
    and (r?'body' or r?'event_key' or r?'action_url' or r?'shipment_id' or r?'cargo_id' or r->>'title' like 'Entry%')),'an archive entry never links a different customer or displays their details');
  perform verify(first_page::text not like '%'||id(502)||'%','foreign line IDs absent');
  perform verify(gc_customer_inbox_v1(id(202),id(102)) @> '{"total":1,"unread":1,"cargo":1,"more":false}', 'second account is isolated');
  cargo:=gc_customer_inbox_v1(id(201),id(101),'cargo');
  perform verify(jsonb_array_length(cargo->'items')=9 and cargo#>>'{items,8,event_key}'='warehouse_received:'||id(401),'old own receipt eligible even beyond first 30');
  perform verify((select count(*) from customer_notifications where read_at is not null)=2,'opening pages does not mark anything read');
  for sample in select * from (values
    (id(201),id(102),'all',null::uuid,null::uuid[],'gc_forbidden','wrong customer'),
    (id(203),id(103),'all',null,null,'gc_forbidden','inactive customer'),
    (id(201),id(101),'unknown',null,null,'gc_invalid','unrecognized filter'),
    (id(201),id(101),'all',id(66),null,'gc_conflict','foreign cursor'),
    (id(201),id(101),'all',null,array[id(1),id(66)],'gc_conflict','foreign read ID in a batch'),
    (id(201),id(101),'all',null,array[id(1),id(67)],'gc_conflict','excluded receipt'),
    (id(201),id(101),'all',null,array[id(2),id(2)],'gc_invalid','duplicate read ID'),
    (id(201),id(101),'all',null,'{}'::uuid[],'gc_invalid','empty batch'),
    (id(201),id(101),'all',null,array[null::uuid],'gc_invalid','missing read ID'),
    (id(201),id(101),'all',null,array(select id(i) from generate_series(1,31) i),'gc_invalid','over 30 entries'),
    (id(201),id(101),'unread',null,array[id(1)],'gc_invalid','mixed filter and acknowledgement')
  ) t(u,c,f,b,m,err,label) loop
    message:=null;
    begin
      perform gc_customer_inbox_v1(sample.u,sample.c,sample.f,sample.b,sample.m);
    exception when raise_exception then message:=sqlerrm;end;
    perform verify(message=sample.err,sample.label);
  end loop;
  perform verify((select count(*) from customer_notifications where read_at is not null)=2,'rejected batches leave every row intact');
  select array_agg((r->>'id')::uuid) into ids from jsonb_array_elements(first_page->'items') r;
  ack:=gc_customer_inbox_v1(id(201),id(101),p_mark=>ids);
  sent:=(ack->>'at')::timestamptz;
  perform verify(ack->'ids'=to_jsonb(ids) and sent is not null,'confirms precisely the submitted 30 entries');
  perform verify((select count(*) from customer_notifications where read_at=sent)=30,'one timestamp for this page only');
  perform gc_customer_inbox_v1(id(201),id(101),p_mark=>array[id(65)]);
  perform verify((select read_at from customer_notifications where id=id(65))=sent,'idempotent acknowledgement keeps previous timestamp');
  second_page:=gc_customer_inbox_v1(id(201),id(101),'unread',id(36));
  perform verify(second_page @> '{"total":65,"unread":33,"more":true}' and jsonb_array_length(second_page->'items')=30
    and second_page#>>'{items,0,id}'=id(35)::text,'a read anchor still paginates unread entries without skipping');
  last_page:=gc_customer_inbox_v1(id(201),id(101),'unread',id(4));
  perform verify(jsonb_array_length(last_page->'items')=3 and last_page->>'more'='false','end of the unread list');
end $$;
reset role;
insert into customer_notifications(id,customer_user_id,kind,created_at) values(id(80),id(201),'account',now());
set local role service_role;
select verify(gc_customer_inbox_v1(id(201),id(101),'all',id(36))#>>'{items,0,id}'=id(35)::text,'concurrent insert does not move the page boundary');
select verify(gc_customer_inbox_v1(id(201),id(101),'unread')#>>'{items,0,id}'=id(80)::text,'the new notification was not silently acknowledged');
reset role;
-- A departure is about a whole load, not about one line of goods.
insert into customer_notifications(id,customer_user_id,kind,title,body,event_key,action_url,created_at)
  values(id(81),id(202),'cargo_shipped','Departed','Load 54','cargo-load:'||id(900)||':shipped','/#load/'||id(900),now()+interval '1 second');
set local role service_role;
select verify(gc_customer_inbox_v1(id(202),id(102),'cargo') @> '{"total":2,"unread":2,"cargo":2}','a departure counts as cargo news');
select verify(r @> jsonb_build_object('id',id(81),'title','Departed','body','Load 54','action_url','/#load/'||id(900)) and not r?'archived',
  'it stays readable and keeps the address of its load') from (select gc_customer_inbox_v1(id(202),id(102))#>'{items,0}' r) x;
reset role;
update customer_directory set auth_user_id=id(270) where id=id(101);
set local role service_role;
do $$
begin
  begin
    perform gc_customer_inbox_v1(id(201),id(101),p_mark=>array[id(1)]);
    raise exception 'unexpected';
  exception when raise_exception then perform verify(sqlerrm='gc_forbidden','stale session after customer relink');end;
end $$;
rollback;
