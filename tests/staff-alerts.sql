-- Only on an isolated local cluster, rolled back even on success.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() !~ '^gc_work_test[0-9]*$' or inet_server_addr() is not null then
    raise exception 'Use an empty local gc_work_test database via a Unix socket';
  end if;
end $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create function public.test_id(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create table public.staff (id uuid primary key,role text,is_active boolean,active boolean);
create table public.staff_alerts(id uuid primary key,title text,body text,severity text,audience_role text,read_by uuid[],created_at timestamptz);
insert into public.staff values (test_id(1),'admin',true,true),(test_id(2),'operations',true,true),(test_id(3),'admin',false,true),(test_id(4),'admin',true,false);
insert into public.staff_alerts select test_id(n),'test #'||n,'text','info',case when n=30 then 'admin' else null end,
  case when n=27 then array[test_id(1)] else null end, now() from generate_series(10,30) n;
grant select on public.staff,public.staff_alerts to service_role;
grant update(active) on public.staff to service_role;
grant update(read_by) on public.staff_alerts to service_role;
\ir ../supabase/migrations/20261226092918_staff_alert_inbox.sql
set local role service_role;
do $$
declare
  r jsonb;
  key uuid;
  a uuid:=test_id(1);
  b uuid:=test_id(2);
begin
  if has_function_privilege('anon','public.gc_staff_alerts_v1(uuid,text,uuid,uuid)','execute') or
    has_function_privilege('authenticated','public.gc_staff_alerts_v1(uuid,text,uuid,uuid)','execute')
    then raise exception 'unexpected direct grant';end if;
  r:=gc_staff_alerts_v1(b);
  if r->>'unread'<>'20' or r->>'total'<>'20' or r->>'more'<>'true' or jsonb_array_length(r->'items')<>8
    or r#>>'{items,0,id}'<>test_id(29)::text or r::text like '%read_by%' or r::text like '%#30%' then
    raise exception 'bad scope'; end if;
  key:=(r#>>'{items,7,id}')::uuid;
  perform gc_staff_alerts_v1(b,p_mark=>key);
  r:=gc_staff_alerts_v1(b,'unread',key);
  if r#>>'{items,0,id}'<>test_id(21)::text or r->>'unread'<>'19' then raise exception 'lost cursor'; end if;
  if (gc_staff_alerts_v1(a)->>'unread')::int<>20 then raise exception 'independent counters';end if;
  perform gc_staff_alerts_v1(b,p_mark=>test_id(27));
  perform gc_staff_alerts_v1(b,p_mark=>test_id(27));
  if (select read_by from public.staff_alerts where id=test_id(27)) is distinct from array[a,b] then
    raise exception 'lost or repeated acknowledgement'; end if;
  begin
    perform gc_staff_alerts_v1(b,p_mark=>test_id(30));
    raise exception 'wrong audience';
  exception when raise_exception then if sqlerrm<>'gc_alert_changed' then raise;end if;end;
  begin
    perform gc_staff_alerts_v1(b,'all',test_id(30));
    raise exception 'wrong anchor';
  exception when raise_exception then if sqlerrm<>'gc_alert_changed' then raise;end if;end;
  foreach key in array array[test_id(3),test_id(4),test_id(5)] loop
    begin
      perform gc_staff_alerts_v1(key);
      raise exception 'bad staff status';
    exception when raise_exception then if sqlerrm<>'gc_forbidden' then raise; end if; end;
  end loop;
  if (select count(*) from public.staff_alerts)<>21 then raise exception 'history lost'; end if;
  raise notice 'PASS staff alerts audience, counts, cursor, independent acknowledgements, no direct grants and inactive accounts';
end $$;
reset role;
create table public.staff_notifications(id uuid primary key,staff_id uuid not null,title text,body text,
  entity_type text,entity_id uuid,action_url text,read_at timestamptz,created_at timestamptz not null);
grant select,update(read_at) on public.staff_notifications to service_role;
insert into public.staff values (test_id(6),'finance',true,true);
update public.staff_alerts set severity='high', created_at=now()-interval '2 months' where id=test_id(10);
-- Same ID and same timestamps across sources, more than fifty personal rows.
insert into public.staff_notifications
  select test_id(n),test_id(1),'Private '||n,'Only for 1','quote_request',test_id(n+500),
    'never-follow',null,now() from generate_series(18,81) n;
insert into public.staff_notifications values
  (test_id(90),test_id(2),'Other staff','not shared','other',test_id(900),'never-follow',null,now()),
  (test_id(91),test_id(6),'Before role change',null,'quote_request',test_id(901),null,null,now());
\ir ../supabase/migrations/20270101172534_staff_alert_priorities.sql
set local role service_role;
do $$
declare
  a uuid:=test_id(1);
  b uuid:=test_id(2);
  r jsonb;
  cursor_id uuid;
  cursor_source text;
  seen text[]:='{}';
  row_key text;
  stamp timestamptz;
  bad jsonb;
begin
  if has_function_privilege('anon','public.gc_staff_alerts_v2(uuid,text,uuid,text,uuid)','execute') or
     has_function_privilege('authenticated','public.gc_staff_alerts_v2(uuid,text,uuid,text,uuid)','execute')
    then raise exception 'direct grant';end if;
  r:=gc_staff_alerts_v2(a,'summary');
  if r->>'unread'<>'84' or r->>'total'<>'85' or r->>'priority'<>'1' or r->>'personal'<>'64'
    or r->>'personal_unread'<>'64' or r->>'more'<>'false' or r->'items'<>'[]'::jsonb
    or r->>'staff_id'<>a::text then raise exception 'inconsistent badge %',r; end if;
  r:=gc_staff_alerts_v2(a);
  if r#>>'{items,0,id}'<>test_id(10)::text or r#>>'{items,0,priority}'<>'true'
    or r::text ~ 'Other staff|read_by|action_url|audience_role|never-follow'
    then raise exception 'priority order or scope'; end if;
  r:=gc_staff_alerts_v2(b,'personal');
  if r->>'personal'<>'1' or r->>'total'<>'21' or r#>>'{items,0,entity_id}' is not null
    or r::text ~ 'Only for 1|Before role|never-follow' then raise exception 'cross-user rows';end if;
  if gc_staff_alerts_v2(test_id(6))->>'personal'<>'0' then raise exception 'finance visibility';end if;
  loop
    r:=gc_staff_alerts_v2(a,'unread',cursor_id,cursor_source);
    if r->>'before' is distinct from cursor_id::text or r->>'before_source' is distinct from cursor_source
      or jsonb_array_length(r->'items')>8 then raise exception 'invalid cursor'; end if;
    for row_key in select (e->>'source')||(e->>'id') from jsonb_array_elements(r->'items') e loop
      if row_key=any(seen) then raise exception 'repeated row %',row_key;end if;
      seen:=array_append(seen,row_key);
    end loop;
    exit when not (r->>'more')::boolean;
    cursor_id:=(r#>>'{items,7,id}')::uuid;
    cursor_source:=r#>>'{items,7,source}';
    perform gc_staff_alerts_v2(a,p_source=>cursor_source,p_mark=>cursor_id);
  end loop;
  if cardinality(seen)<>84 then raise exception 'lost cursor row %',cardinality(seen);end if;
  r:=gc_staff_alerts_v2(a,'personal');
  if r->>'personal'<>'64' or r#>>'{items,0,entity_type}'<>'quote_request'
    or r#>>'{items,0,entity_id}'<>test_id(581)::text then raise exception 'missing request'; end if;
  perform gc_staff_alerts_v2(a,p_source=>'personal',p_mark=>test_id(30));
  select read_at into stamp from public.staff_notifications where id=test_id(30);
  perform gc_staff_alerts_v2(a,p_source=>'personal',p_mark=>test_id(30));
  if stamp is null or (select read_at from public.staff_notifications where id=test_id(30))<>stamp
    or (select a=any(read_by) from public.staff_alerts where id=test_id(30)) then raise exception 'wrong source';end if;
  perform gc_staff_alerts_v2(a,p_source=>'staff',p_mark=>test_id(10));
  if gc_staff_alerts_v2(a,'priority')->'items'<>'[]'::jsonb or gc_staff_alerts_v2(b,'priority')->>'priority'<>'1'
    or gc_staff_alerts_v2(a,'all')->>'total'<>'85' then raise exception 'priority leaked or history changed';end if;
  for bad in select value from jsonb_array_elements('[
    [3,"unread",null,null,null,"gc_forbidden"], [4,"all",null,null,null,"gc_forbidden"],
    [5,"summary",null,null,null,"gc_forbidden"],[6,"personal",null,null,null,"gc_forbidden"],
    [6,"unread",null,"personal",91,"gc_forbidden"],[2,"personal",30,"personal",null,"gc_alert_changed"],
    [2,"unread",null,"personal",30,"gc_alert_changed"],[2,"unread",null,"staff",30,"gc_alert_changed"],
    [1,"priority",29,"staff",null,"gc_alert_changed"],[1,"summary",30,"staff",null,"gc_invalid"],
    [1,"other",null,null,null,"gc_invalid"],[1,"all",null,"staff",30,"gc_invalid"],
    [1,"unread",30,null,null,"gc_invalid"],[1,"unread",null,"staff",null,"gc_invalid"],
    [1,"unread",null,"other",30,"gc_invalid"],[1,"unread",30,"staff",30,"gc_invalid"]
  ]') loop
    begin
      perform gc_staff_alerts_v2(test_id((bad->>0)::int),bad->>1,test_id((bad->>2)::int),bad->>3,test_id((bad->>4)::int));
      raise exception 'accepted invalid request %',bad;
    exception when raise_exception then if sqlerrm<>(bad->>5) then raise;end if;end;
  end loop;
  raise notice 'PASS staff inbox v2 role scope, identity, personal history, priority, tied-page reads and badge';
end $$;
rollback;
