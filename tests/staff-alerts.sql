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
rollback;
