-- Run with psql -Xq -d gc_work_test -f tests/erbil-receipt.sql on disposable PostgreSQL.
\ir support/staff-fixture.sql
create table public.cargo_loads (
  id uuid primary key, load_code text, status text, arrived_at timestamptz, updated_by uuid
);
create table public.cargo_load_items (id uuid primary key, load_id uuid not null, boxes integer);
create table public.cargo_parcels (
  id uuid primary key, tracking_number text unique, item_id uuid, load_id uuid,
  erbil_scanned_at timestamptz, erbil_scanned_by uuid, delivered_at timestamptz,
  kind text default 'carrier', carton_no integer, carton_total integer, created_at timestamptz default now()
);
create index on public.cargo_load_items(load_id);
create index on public.cargo_parcels(item_id,kind,created_at);
create view public.cargo_load_totals with (security_invoker=true) as
  select load_id,count(*)::integer as lines from public.cargo_load_items group by load_id;
grant select on public.cargo_loads,public.cargo_load_items,public.cargo_parcels,public.cargo_load_totals to service_role;
grant update on public.cargo_loads,public.cargo_parcels to service_role;
\ir ../supabase/migrations/20261220201822_scan_load_progress.sql
\ir ../supabase/migrations/20261220233430_erbil_receipt_control.sql

insert into public.cargo_loads(id,load_code,status) values
  (fixture.id(21),'A','shipped'),(fixture.id(22),'B','shipped'),(fixture.id(23),'C','closed'),
  (fixture.id(24),'D','receiving'),(fixture.id(25),'E','arrived'),(fixture.id(26),'F','shipped');
insert into public.cargo_load_items values
  (fixture.id(31),fixture.id(21),100),(fixture.id(32),fixture.id(22),1),
  (fixture.id(33),fixture.id(23),1),(fixture.id(34),fixture.id(24),1),
  (fixture.id(35),fixture.id(25),3),(fixture.id(36),fixture.id(25),0),
  (fixture.id(37),fixture.id(26),0);
insert into public.cargo_parcels(id,tracking_number,load_id,item_id)
  select fixture.id(n+100),'A-'||n,fixture.id(21),fixture.id(31) from generate_series(1,100) n;
insert into public.cargo_parcels(id,tracking_number,load_id,item_id,kind) values
  (fixture.id(41),'B-1',fixture.id(22),fixture.id(32),'carrier'),
  (fixture.id(42),'B-2',fixture.id(22),fixture.id(32),'sticker'),
  (fixture.id(43),'B-3',fixture.id(22),fixture.id(32),'carrier'),
  (fixture.id(44),'C-1',fixture.id(23),fixture.id(33),'carrier'),
  (fixture.id(45),'D-1',fixture.id(24),fixture.id(34),'carrier'),
  (fixture.id(46),'E-1',fixture.id(25),fixture.id(35),'sticker'),
  (fixture.id(47),'E-2',fixture.id(25),fixture.id(35),'carrier');
set local role anon;
select fixture.denied($q$select public.cargo_erbil_scan_v2('A-1',fixture.id(1),null,null,null)$q$,'42501','no anonymous scan');
select fixture.denied('select * from public.gc_erbil_load_totals','42501','load totals are private');
reset role;
set local role authenticated;
select fixture.denied($q$select public.cargo_erbil_scan_v2('A-1',fixture.id(1),null,null,null)$q$,'42501','no direct customer scan');
select fixture.denied('select * from public.gc_erbil_receipt_lines','42501','receipt lines are private');
reset role;
select fixture.check_ok((select bool_and(not prosecdef and proconfig @> array['search_path=""'])
  from pg_proc where proname in ('cargo_erbil_scan_v2','gc_scan_load_progress')), 'invoker and fixed search path');
set local role service_role;
do $test$
declare a uuid := fixture.id(21); b uuid := fixture.id(22); actor uuid := fixture.id(1); r jsonb;
begin
  for i in 1..95 loop
    r := public.cargo_erbil_scan_v2('A-'||i,actor,a,null,null);
    if (r#>>'{load_cartons,in_erbil}')::int <> i or (r->>'first_scan')::boolean is not true then
      raise exception 'A scan counted incorrectly';
    end if;
  end loop;
  perform fixture.check_ok(r->'load_cartons' @> '{"expected":100,"in_erbil":95,"missing":5,"lines_complete":0}' and
    jsonb_array_length(r#>'{cartons,not_scanned}')=5, '95 scans show partial receipt and missing labels');
  for i in 1..3 loop
    r := public.cargo_erbil_scan_v2('B-'||i,actor,a,null,null);
    perform fixture.check_ok(r @> '{"confirmation_required":true,"expected_load":{"load_code":"A"},"actual_load":{"load_code":"B"}}'
      and not (r ? 'item' or r ? 'first_scan'), 'different load pauses without a receipt or customer details');
  end loop;
  for i in 1..2 loop
    r := public.cargo_erbil_scan_v2('A-'||i,fixture.id(2),a,null,null);
    perform fixture.check_ok(r @> '{"first_scan":false,"load_cartons":{"in_erbil":95}}','repeats never add to progress');
  end loop;
  perform fixture.check_ok((select count(*)=95 from public.cargo_parcels where erbil_scanned_by=actor) and
    (select count(*)=0 from public.cargo_parcels where load_id=b and erbil_scanned_at is not null) and
    (select status='shipped' and arrived_at is null from public.cargo_loads where id=b),
    '100 reads only registered 95 and did not change load B');
  r := public.cargo_erbil_scan_v2('B-1',actor,a,b,fixture.id(41));
  perform fixture.check_ok(r @> '{"first_scan":true,"load":{"load_code":"B"},"cartons":{"expected":3,"missing":2,"complete":false}}'
    and (select cartons_in_erbil=95 from public.gc_erbil_load_totals where load_id=a),
    'approval registers only on B and a mixed line cannot finish at the smaller declared count');
  perform fixture.check_ok(public.cargo_erbil_scan_v2('B-1',actor,a,b,fixture.id(41)) @> '{"first_scan":false}',
    'retry after lost confirmation response is idempotent');
  r := public.cargo_erbil_scan_v2('B-2',actor,null,null,null);
  perform fixture.check_ok(r @> '{"load_cartons":{"expected":3,"in_erbil":2,"missing":1}}','unfiltered station still receives actual load');
  for i in 96..100 loop
    r := public.cargo_erbil_scan_v2('A-'||i,actor,a,null,null);
    if i=98 then
      perform fixture.check_ok(r @> '{"load_cartons":{"in_erbil":98,"missing":2,"lines_complete":0}}'
        and (select cartons_in_erbil=98 and cartons_expected=100 and carton_lines_complete=0 from public.gc_erbil_load_totals where load_id=a),
        '98 of 100 agrees in scan and load list');
    end if;
  end loop;
  perform fixture.check_ok(r @> '{"load_cartons":{"in_erbil":100,"missing":0,"lines_complete":1},"cartons":{"complete":true}}'
    and (select cartons_in_erbil=100 and cartons_expected=100 and carton_lines_complete=1 from public.gc_erbil_load_totals where load_id=a),
    '100 of 100 complete');
  r := public.cargo_erbil_scan_v2('E-1',actor,fixture.id(25),null,null);
  perform fixture.check_ok(r @> '{"load_cartons":{"lines":2,"lines_complete":0,"lines_unknown":1,"missing":2},"cartons":{"unlabelled":1}}'
    and (select carton_lines_unknown=1 from public.gc_erbil_load_totals where load_id=fixture.id(25)),
    'manual arrival does not check in unlabelled or unknown lines');
end $test$;
select fixture.denied($q$select public.cargo_erbil_scan_v2('B-3',fixture.id(1),fixture.id(21),fixture.id(22),fixture.id(42))$q$,
  'cargo_confirmation_changed','approval tied to one carton');
select fixture.denied($q$select public.cargo_erbil_scan_v2('B-3',fixture.id(1),fixture.id(21),fixture.id(22),null)$q$,
  'cargo_invalid_confirmation','partial confirmation refused');
select fixture.denied($q$select public.cargo_erbil_scan_v2('B-3',fixture.id(1),fixture.id(29),null,null)$q$,
  'cargo_confirmation_changed','stale selected load refused');
select fixture.denied($q$select public.cargo_erbil_scan_v2('C-1',fixture.id(1),fixture.id(21),fixture.id(23),fixture.id(44))$q$,
  'cargo_load_closed','cannot override closed load');
select fixture.denied($q$select public.cargo_erbil_scan_v2('D-1',fixture.id(1),null,null,null)$q$,
  'cargo_load_not_shipped','cannot receive at origin');
select fixture.denied($q$select public.cargo_erbil_scan_v2('NONE',fixture.id(1),null,null,null)$q$,
  'cargo_parcel_not_found','unknown label refused');
update public.cargo_parcels set load_id=fixture.id(21),item_id=fixture.id(31) where tracking_number='B-3';
select fixture.denied($q$select public.cargo_erbil_scan_v2('B-3',fixture.id(1),fixture.id(21),fixture.id(22),fixture.id(43))$q$,
  'cargo_confirmation_changed','a reassigned code requires a new decision even when now on A');
select fixture.check_ok((select erbil_scanned_at is null from public.cargo_parcels where tracking_number='B-3'),
  'stale approval left no receipt');
reset role;
insert into public.cargo_parcels(id,tracking_number,load_id,item_id,erbil_scanned_at)
  select fixture.id(1000+n),'F-'||n,fixture.id(26),fixture.id(37),case when n<20000 then now() end
  from generate_series(1,20100) n;
analyze public.cargo_parcels;
set local role service_role;
select fixture.check_ok(public.cargo_erbil_scan_v2('F-20000',fixture.id(1),fixture.id(26),null,null)
  @> '{"load_cartons":{"expected":20100,"in_erbil":20000,"missing":100}}'
  and jsonb_array_length(public.gc_scan_load_progress(fixture.id(26),fixture.id(37))#>'{cartons,not_scanned}')=60,
  'large load counts are exact, missing codes stay bounded');
reset role;
rollback;
