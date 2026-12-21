-- Run with psql -Xq -d gc_work_test -f tests/carton-packing.sql on a disposable local cluster.
\ir support/staff-fixture.sql
alter table public.customer_directory add column id uuid, add column gc_code text, add column is_active boolean default true;
insert into public.customer_directory(id,gc_code) values(fixture.id(71),'GC-340'),(fixture.id(72),'GC-370');
create table public.cargo_loads (
  id uuid primary key,load_code text,origin text,mode text default 'land',status text,shipped_at timestamptz,
  arrived_at timestamptz,updated_by uuid
);
create table public.cargo_load_items (
  id uuid primary key,load_id uuid references public.cargo_loads,boxes int,pieces int,directory_customer_id uuid,
  gc_code text,item_type text,erbil_arrived_at timestamptz,delivered_at timestamptz,delivered_by uuid,weight_kg numeric,amount_usd numeric
);
create table public.cargo_parcels (
  id uuid primary key,tracking_number text unique,carrier text,load_id uuid,item_id uuid references public.cargo_load_items on delete cascade,
  directory_customer_id uuid,gc_code text,received_on date default current_date,read_method text,created_at timestamptz default now(),
  kind text default 'carrier',carton_no int,carton_total int,erbil_scanned_at timestamptz,erbil_scanned_by uuid,delivered_at timestamptz,delivered_by uuid
);
create index on public.cargo_parcels(item_id,kind,created_at);
create table public.cargo_prealerts(tracking_number text,directory_customer_id uuid,origin text,expected_boxes int,status text,created_at timestamptz);
create table public.gc_transit_board(kind text,id uuid,code text,origin text,days_left int);
create view public.cargo_load_totals with(security_invoker=true) as
  select load_id,count(*)::integer as lines,sum(boxes)::integer as boxes from public.cargo_load_items group by load_id;
create view public.gc_warehouse_flags with(security_invoker=true) as
  select null::text as kind,null::uuid as load_id,null::text as code,null::text as origin,null::uuid as item_id,
    null::text as gc_code,null::text as tracking,null::int as expected,null::int as actual,null::int as days where false;
grant select on all tables in schema public to service_role;
grant update on public.customer_directory,public.cargo_loads,public.cargo_load_items to service_role;
grant all on public.cargo_parcels to service_role;
\ir ../supabase/migrations/20261218163532_inventory_and_stocktakes.sql
\ir ../supabase/migrations/20261220201822_scan_load_progress.sql
\ir ../supabase/migrations/20261220233430_erbil_receipt_control.sql
insert into public.cargo_loads(id,load_code,origin,status) values
  (fixture.id(51),'D1','dubai','receiving'),(fixture.id(52),'C2','china','receiving'),
  (fixture.id(53),'D3','dubai','receiving'),(fixture.id(54),'D4','dubai','shipped');
insert into public.cargo_load_items(id,load_id,boxes,pieces,directory_customer_id,gc_code,item_type,weight_kg,amount_usd) values
  (fixture.id(61),fixture.id(51),0,7,fixture.id(71),'GC-340','Type A',2.5,37.5),
  (fixture.id(62),fixture.id(52),7,0,fixture.id(71),'GC-340','Type B',null,null),
  (fixture.id(63),fixture.id(53),0,3,fixture.id(71),'GC-340','Type C',null,null),
  (fixture.id(64),fixture.id(53),0,4,fixture.id(71),'GC-340','Type D',null,null),
  (fixture.id(65),fixture.id(53),1,0,fixture.id(72),'GC-370','Type A',null,null),
  (fixture.id(66),fixture.id(54),2,0,fixture.id(72),'GC-370','Type A',null,null);
insert into public.cargo_parcels(id,tracking_number,load_id,item_id,directory_customer_id,gc_code)
  select fixture.id(n+100),'JTE3000000'||lpad(n::text,4,'0'),i.load_id,i.id,i.directory_customer_id,i.gc_code
  from generate_series(1,23) n join public.cargo_load_items i on i.id=fixture.id(case when n<=7 then 61 when n<=14 then 62
    when n<=17 then 63 when n<=21 then 64 when n=22 then 65 else 66 end);
revoke usage on schema private from service_role;
\ir ../supabase/migrations/20261221001421_customer_carton_packing.sql
create function fixture.pack(line_no int,first_num int,last_num int,request_no int,operator_id int default 3)
returns jsonb language sql as $$
  select public.cargo_seal_carton_v1(i.load_id,i.id,i.directory_customer_id,i.gc_code,
    array(select tracking_number from public.cargo_parcels where id between fixture.id(100+first_num) and fixture.id(100+last_num) order by id desc),
    fixture.id(request_no),fixture.id(operator_id)) from public.cargo_load_items i where id=fixture.id(line_no)
$$;
set local role anon;
select fixture.denied($q$select * from public.cargo_packed_cartons$q$,'42501','no anonymous carton data');
select fixture.denied($q$select * from public.gc_cargo_packing_rows$q$,'42501','anonymous cannot read parcel links');
set local role authenticated;
select fixture.denied($q$select public.cargo_seal_carton_v1(null,null,null,null,null,null,null)$q$,'42501','only backend can seal');
select fixture.denied($q$select public.cargo_reopen_carton_v1(null,null,null,null)$q$,'42501','only backend can reopen');
set local role service_role;
update public.customer_directory set is_active=false where id=fixture.id(71);
select fixture.denied('select fixture.pack(61,1,7,301)','cargo_pack_customer','inactive customer cannot be packed');
update public.customer_directory set is_active=true where id=fixture.id(71);
select fixture.check_ok((select count(*)=22 from public.gc_current_inventory),'all ungrouped cartons unchanged');
select fixture.denied('select fixture.pack(61,1,7,301,5)','gc_forbidden','other origin cannot seal');
select fixture.denied('select fixture.pack(61,1,7,301,8)','gc_forbidden','destination cannot seal');
select fixture.denied('select fixture.pack(61,1,7,301,4)','gc_forbidden','finance cannot seal');
select fixture.denied('select fixture.pack(61,1,8,301)','cargo_pack_changed','wrong load same customer rejected');
select fixture.denied('select fixture.pack(63,15,22,301)','cargo_pack_changed','same load different customer rejected');
select fixture.denied('select fixture.pack(66,23,23,301)','cargo_pack_departed','shipped cartons cannot be sealed');
select fixture.denied($q$select public.cargo_seal_carton_v1(fixture.id(51),fixture.id(61),fixture.id(71),'GC-340',
  array['JTE30000000001','JTE30000000001'],fixture.id(301),fixture.id(3))$q$,'cargo_pack_invalid','duplicates rejected');
select fixture.denied($q$select public.cargo_seal_carton_v1(fixture.id(51),fixture.id(61),fixture.id(71),'GC-340',
  array['JTE30000000001','MISSING'],fixture.id(301),fixture.id(3))$q$,'cargo_pack_changed','missing parcel does not seal the rest');
select fixture.check_ok((select count(*)=0 from public.cargo_packed_cartons) and
  (select count(packed_carton_id)=0 from public.cargo_parcels),'zero writes on refused selections');
insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,reason,actor)
  values(fixture.id(401),fixture.id(107),'JTE30000000007','dubai','hold','check',fixture.id(3));
select fixture.denied('select fixture.pack(61,1,7,301)','cargo_pack_blocked','hold blocks a mixed batch');
insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,reason,actor)
  values(fixture.id(402),fixture.id(107),'JTE30000000007','dubai','resolved','verified',fixture.id(3));

do $$
declare
  r jsonb; b public.cargo_packed_cartons;
begin
  r:=fixture.pack(61,1,7,301);
  select * into b from public.cargo_packed_cartons where request_id=fixture.id(301);
  perform fixture.check_ok(r @> '{"created":true,"carton":{"parcel_count":7}}' and b.code~'^GC-340-[0-9A-F]{12}-C001$','7 waybills, one printable code');
  perform fixture.check_ok((select count(*)=7 from public.cargo_parcels where item_id=b.item_id and packed_carton_id=b.id)
    and (select pieces=7 and boxes=0 and weight_kg=2.5 and amount_usd=37.5 from public.cargo_load_items where id=b.item_id),
    'original tracking history, price and intake quantities preserved');
  perform fixture.check_ok((select physical_boxes=1 and cartons_expected=1 and packed_cartons=1 and packed_parcels=7 and cartons_registered=1 from public.gc_erbil_load_totals where load_id=b.load_id)
    and public.gc_scan_load_progress(b.load_id,b.item_id)#>>'{cartons,not_scanned,0,code}'=b.code,'one outstanding label, one physical box');
  perform fixture.check_ok((select count(*)=1 and max(tracking)=b.code and max(kind)='sticker' from public.gc_current_inventory where load_id=b.load_id),'one origin stock unit, no phantom parcels');
  perform fixture.check_ok(fixture.pack(61,1,7,301) @> jsonb_build_object('created',false,'carton',jsonb_build_object('code',b.code)),
    'lost-response retry returns the same label');
  perform fixture.denied('select fixture.pack(61,1,6,301)','cargo_pack_changed','request id bound to contents');
  perform fixture.denied('select fixture.pack(61,1,7,302)','cargo_pack_changed','cannot pack twice');
  perform fixture.denied(format('insert into public.cargo_parcels(id,tracking_number) values(gen_random_uuid(),%L)',b.code),'23505','outer code reserved');
  perform fixture.denied('delete from public.cargo_parcels where id=fixture.id(101)','cargo_packed_member','cannot remove an inner waybill');
  perform fixture.denied('update public.cargo_load_items set gc_code=''GC-777'' where id=fixture.id(61)','cargo_packed_member','cannot silently change the customer');
  perform fixture.denied(format('select public.cargo_reopen_carton_v1(%L,%L,%L,fixture.id(5))',b.load_id,b.id,b.code),'gc_forbidden','foreign depot cannot reopen');
  r:=public.cargo_reopen_carton_v1(b.load_id,b.id,b.code,fixture.id(3));
  perform fixture.check_ok(r @> '{"reopened":true,"parcel_count":7}'
    and (select count(*)=7 from public.cargo_parcels where load_id=b.load_id and packed_carton_id is null),'reopening releases members without deleting history');
  perform fixture.check_ok(public.cargo_reopen_carton_v1(b.load_id,b.id,b.code,fixture.id(3)) @> '{"reopened":false}','reopening twice is safe');
end $$;
do $$
declare
  x jsonb; b public.cargo_packed_cartons; old public.cargo_packed_cartons; t timestamptz;
begin
  select * into old from public.cargo_packed_cartons where request_id=fixture.id(301);
  x:=fixture.pack(61,1,7,302);
  select * into b from public.cargo_packed_cartons where request_id=fixture.id(302);
  perform fixture.check_ok(b.code<>old.code and b.id<>old.id,'reseal creates a fresh barcode');
  update public.cargo_loads set status='shipped',shipped_at=now() where id=b.load_id;
  perform fixture.denied(format('select public.cargo_reopen_carton_v1(%L,%L,%L,fixture.id(3))',b.load_id,b.id,b.code),'cargo_pack_departed','sealed for the journey');
  perform fixture.denied(format('select public.cargo_erbil_scan_v2(%L,fixture.id(8),null,null,null)',old.code),'cargo_pack_retired','old labels cannot receive a new carton');
  perform fixture.denied('update public.cargo_parcels set erbil_scanned_at=now() where id=fixture.id(101)','cargo_scan_outer_label','legacy scan cannot bypass seal');
  perform fixture.denied('update public.cargo_parcels set delivered_at=now() where id=fixture.id(101)','cargo_packed_not_received','no premature delivery');
  perform fixture.denied('update public.cargo_load_items set delivered_at=now() where id=fixture.id(61)','cargo_packed_not_received','legacy line delivery cannot bypass seal');
  x:=public.cargo_erbil_scan_v2('JTE30000000001',fixture.id(8),b.load_id,null,null);
  perform fixture.check_ok(x->>'outer_code'=b.code and (x->>'outer_required')::boolean,'inner scan points at the outer code');
  x:=public.cargo_erbil_scan_v2(b.code,fixture.id(8),fixture.id(54),null,null);
  perform fixture.check_ok(x @> '{"confirmation_required":true,"expected_load":{"load_code":"D4"},"actual_load":{"load_code":"D1"}}'
    and x->>'parcel_id'=b.id::text and not (x ? 'item'),'wrong load requires explicit confirmation on the outer code');
  perform fixture.denied(format('select public.cargo_erbil_scan_v2(%L,fixture.id(8),fixture.id(54),%L,%L)',b.code,b.load_id,old.id),
    'cargo_confirmation_changed','old approval cannot be reused');
  perform fixture.check_ok((select count(erbil_scanned_at)=0 from public.cargo_parcels where load_id=b.load_id)
    and (select status='shipped' from public.cargo_loads where id=b.load_id),'refused actions did not touch any of the seven or their load');
  x:=public.cargo_erbil_scan_v2(b.code,fixture.id(8),fixture.id(54),b.load_id,b.id);
  perform fixture.check_ok(x @> '{"first_scan":true,"kind":"packed","packed":{"parcel_count":7},"cartons":{"expected":1,"in_erbil":1,"complete":true,"missing":0},"load_cartons":{"expected":1,"in_erbil":1,"lines_complete":1}}',
    'one outer scan receives seven as one carton');
  select erbil_scanned_at into t from public.cargo_packed_cartons where id=b.id;
  perform fixture.check_ok((select count(*)=7 and bool_and(erbil_scanned_at=t and erbil_scanned_by=fixture.id(8)) from public.cargo_parcels where packed_carton_id=b.id)
    and (select count(*)=1 and bool_and(tracking=b.code and depot='hawler') from public.gc_current_inventory where load_id=b.load_id)
    and not exists(select 1 from public.gc_warehouse_flags where load_id=b.load_id),'same instant for all seven, one stock unit and no false shortages');
  x:=public.cargo_erbil_scan_v2(b.code,fixture.id(1),b.load_id,null,null);
  perform fixture.check_ok(x @> '{"first_scan":false,"load_cartons":{"in_erbil":1}}'
    and (select bool_and(erbil_scanned_at=t and erbil_scanned_by=fixture.id(8)) from public.cargo_parcels where packed_carton_id=b.id),'repeat does not reassign or count twice');
  insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,reason,actor)
    values(fixture.id(403),b.id,b.code,'hawler','hold','check',fixture.id(8));
  perform fixture.denied('update public.cargo_parcels set delivered_at=now() where id=fixture.id(101)','gc_blocked','delivery respects an outer hold');
  insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,reason,actor)
    values(fixture.id(404),b.id,b.code,'hawler','resolved','verified',fixture.id(8));
  update public.cargo_parcels set delivered_at=now() where packed_carton_id=b.id;
  perform fixture.check_ok(not exists(select 1 from public.gc_current_inventory where load_id=b.load_id)
    and (select cartons_delivered=1 from public.gc_erbil_load_totals where load_id=b.load_id),'delivered carton leaves inventory only once');
end $$;

do $$
declare
  r jsonb;
  b public.cargo_packed_cartons;
begin
  r:=fixture.pack(62,8,11,303,5);
  r:=fixture.pack(62,12,14,304,5);
  perform fixture.check_ok((select cartons_expected=2 and physical_boxes=2 and packed_parcels=7 and packed_cartons=2
    from public.gc_erbil_load_totals where load_id=fixture.id(52)),'seven counted boxes repacked into two cartons in China');
  update public.cargo_loads set status='shipped' where id=fixture.id(52);
  select * into b from public.cargo_packed_cartons where request_id=fixture.id(303);
  r:=public.cargo_erbil_scan_v2(b.code,fixture.id(8),b.load_id,null,null);
  perform fixture.check_ok(r @> '{"cartons":{"expected":2,"in_erbil":1,"missing":1,"complete":false},"packed":{"parcel_count":4}}'
    and r#>>'{cartons,not_scanned,0,code}'=(select code from public.cargo_packed_cartons where request_id=fixture.id(304))
    and (select count(*)=1 and max(expected)=2 and max(actual)=1 from public.gc_warehouse_flags where load_id=b.load_id),
    'partial unloading names just the other outer sticker and one missing carton');
  perform fixture.check_ok((select pending_packed=1 from public.gc_erbil_receipt_lines where id=b.item_id),
    'a partial packed line cannot be offered for delivery');
  select * into b from public.cargo_packed_cartons where request_id=fixture.id(304);
  r:=public.cargo_erbil_scan_v2(b.code,fixture.id(8),b.load_id,null,null);
  perform fixture.check_ok(r @> '{"cartons":{"complete":true},"load_cartons":{"expected":2,"in_erbil":2}}','both outer codes required');
end $$;

do $$
declare r jsonb; b public.cargo_packed_cartons;
begin
  r:=fixture.pack(63,15,21,305);
  select * into b from public.cargo_packed_cartons where request_id=fixture.id(305);
  perform fixture.check_ok((select count(*)=2 and sum(shared)=1 and sum(physical_boxes)=1 and sum(packed_parcels)=7
    from public.gc_erbil_receipt_lines where id=any(b.item_ids)) and
    (select cartons_expected=2 and packed_cartons=1 and packed_parcels=7 from public.gc_erbil_load_totals where load_id=b.load_id),
    'carton shared across two types is counted once, other customer remains separate');
  update public.cargo_loads set status='shipped' where id=b.load_id;
  r:=public.cargo_erbil_scan_v2(b.code,fixture.id(8),b.load_id,null,null);
  perform fixture.check_ok(r @> '{"load_cartons":{"expected":2,"in_erbil":1,"lines":3,"lines_complete":2,"missing":1}}'
    and (select count(*)=2 from public.gc_erbil_receipt_lines where id=any(b.item_ids) and scanned=1 and expected=1)
    and (select erbil_scanned_at is null from public.cargo_parcels where id=fixture.id(122)),
    'one scan reaches both lines but not other customers');
  r:=public.cargo_erbil_scan_v2('JTE30000000022',fixture.id(8),b.load_id,null,null);
  perform fixture.check_ok(r @> '{"kind":"carrier","first_scan":true,"load_cartons":{"expected":2,"in_erbil":2,"missing":0,"lines_complete":3}}',
    'ordinary waybill still works on a shared load');
  update public.cargo_load_items set delivered_at=now(), delivered_by=fixture.id(8) where id=b.item_id;
  perform fixture.check_ok((select cartons_delivered=0 from public.gc_erbil_load_totals where load_id=b.load_id)
    and exists(select 1 from public.gc_current_inventory where parcel_id=b.id),'an incomplete shared handover keeps the physical carton in inventory');
  update public.cargo_load_items set delivered_at=now(), delivered_by=fixture.id(8) where id=any(b.item_ids) and id<>b.item_id;
  perform fixture.check_ok((select cartons_delivered=1 from public.gc_erbil_load_totals where load_id=b.load_id)
    and not exists(select 1 from public.gc_current_inventory where parcel_id=b.id),'completed shared delivery counts once');
  update public.cargo_load_items set delivered_at=null, delivered_by=null where id=any(b.item_ids);
  perform fixture.check_ok((select count(delivered_at)=0 from public.cargo_parcels where packed_carton_id=b.id)
    and (select count(*)=1 from public.gc_current_inventory where parcel_id=b.id),'manager correction restores the sealed carton once');
  r:=public.cargo_erbil_scan_v2('JTE30000000023',fixture.id(8),fixture.id(54),null,null);
  perform fixture.check_ok(r @> '{"cartons":{"expected":2,"in_erbil":1,"unlabelled":1,"missing":1,"complete":false}}','unlabelled cartons remain outstanding');
end $$;
reset role;
rollback;
