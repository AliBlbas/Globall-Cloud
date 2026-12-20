-- One isolated, disposable Unix-socket database. No production rows or tokens.
\ir support/staff-fixture.sql
create table public.cargo_load_items(id uuid primary key, load_id uuid not null, boxes integer);
create table public.cargo_parcels(
  id uuid primary key, load_id uuid not null, item_id uuid not null references public.cargo_load_items,
  tracking_number text not null, kind text, carton_no integer, carton_total integer,
  erbil_scanned_at timestamptz, delivered_at timestamptz, created_at timestamptz not null default now()
);
create index on public.cargo_load_items(load_id);
create index on public.cargo_parcels(load_id,created_at desc);
create index on public.cargo_parcels(item_id,kind,created_at);
grant select on public.cargo_load_items, public.cargo_parcels to service_role;
\ir ../supabase/migrations/20261220201822_scan_load_progress.sql

insert into public.cargo_load_items values
  (fixture.id(101),fixture.id(1),5), (fixture.id(102),fixture.id(1),0),
  (fixture.id(103),fixture.id(1),1), (fixture.id(104),fixture.id(1),0),
  (fixture.id(105),fixture.id(1),3), (fixture.id(106),fixture.id(2),99),
  (fixture.id(107),fixture.id(3),null);
insert into public.cargo_parcels
  (id,load_id,item_id,tracking_number,kind,carton_no,carton_total,erbil_scanned_at,delivered_at)
values
  (fixture.id(301),fixture.id(1),fixture.id(101),'TEST1','carrier',null,null,now(),now()),
  (fixture.id(303),fixture.id(1),fixture.id(101),'TEST3',null,null,null,null,null),
  (fixture.id(302),fixture.id(1),fixture.id(101),'TEST2','sticker',2,5,null,null),
  (fixture.id(304),fixture.id(1),fixture.id(102),'TEST4','carrier',null,null,now(),null),
  (fixture.id(305),fixture.id(1),fixture.id(102),'TEST5','carrier',null,null,null,null),
  (fixture.id(306),fixture.id(1),fixture.id(103),'TEST6','sticker',1,2,now(),null),
  (fixture.id(307),fixture.id(1),fixture.id(103),'TEST7','sticker',2,2,now(),null),
  (fixture.id(308),fixture.id(2),fixture.id(106),'OTHER','carrier',null,null,now(),null);

set local role anon;
select fixture.denied('select public.gc_scan_load_progress(fixture.id(1),fixture.id(101))','42501','anonymous calls denied');
reset role;
set local role authenticated;
select fixture.denied('select public.gc_scan_load_progress(fixture.id(1),fixture.id(101))','42501','direct signed-in calls denied');
reset role;
select fixture.check_ok(
  (select not prosecdef and provolatile = 's' and proconfig @> array['search_path=""']
   from pg_proc where oid='public.gc_scan_load_progress(uuid,uuid)'::regprocedure),
  'stable function has a fixed path and no extra privileges');

set local role service_role;
select fixture.check_ok(public.gc_scan_load_progress(fixture.id(1),fixture.id(101)) =
  '{"cartons":{"expected":5,"registered":3,"in_erbil":1,"delivered":1,"missing":4,"unlabelled":2,
    "complete":false,"not_scanned":[
      {"code":"TEST2","kind":"sticker","carton_no":2,"carton_total":5},
      {"code":"TEST3","kind":"carrier","carton_no":null,"carton_total":null}]},
    "load_cartons":{"lines":5,"lines_complete":1,"expected":12,"in_erbil":4,"missing":8}}'::jsonb,
  'exact partial progress and wire format, stable order on same timestamp, no other load details');
select fixture.check_ok(public.gc_scan_load_progress(fixture.id(1),fixture.id(102))->'cartons'
  @> '{"expected":2,"in_erbil":1,"missing":1,"complete":false,"unlabelled":0}'::jsonb, 'loose goods count by waybills');
select fixture.check_ok(public.gc_scan_load_progress(fixture.id(1),fixture.id(103))->'cartons'
  @> '{"expected":2,"in_erbil":2,"complete":true,"missing":0,"not_scanned":[]}'::jsonb, 'extra scans lift the expected count');
select fixture.check_ok(public.gc_scan_load_progress(fixture.id(1),fixture.id(104))->'cartons' =
  '{"expected":0,"registered":0,"in_erbil":0,"delivered":0,"complete":false,"missing":0,"unlabelled":0,"not_scanned":[]}'::jsonb,
  'empty line is never complete');
select fixture.check_ok(public.gc_scan_load_progress(fixture.id(1),fixture.id(105))->'cartons' =
  '{"expected":3,"registered":0,"in_erbil":0,"delivered":0,"complete":false,"missing":3,"unlabelled":3,"not_scanned":[]}'::jsonb,
  'cartons without barcodes still count');
select fixture.check_ok(public.gc_scan_load_progress(fixture.id(2),fixture.id(101)) is null
  and public.gc_scan_load_progress(null,fixture.id(101)) is null
  and public.gc_scan_load_progress(fixture.id(1),null) is null, 'wrong load and incomplete keys return no progress');
reset role;

insert into public.cargo_parcels(id,load_id,item_id,tracking_number,erbil_scanned_at)
  select fixture.id(n+1000),fixture.id(3),fixture.id(107),'TEST-'||n,case when n<=19900 then now() end
  from generate_series(20101,1,-1) n;
analyze public.cargo_parcels;
set local role service_role;
do $$ declare r jsonb := public.gc_scan_load_progress(fixture.id(3),fixture.id(107)); begin
  perform fixture.check_ok(r->'load_cartons' = '{"lines":1,"lines_complete":0,"expected":20101,"in_erbil":19900,"missing":201}'::jsonb,
    'load totals exceed the previous 20000 parcel read ceiling');
  perform fixture.check_ok((r#>>'{cartons,registered}')::int = 20101 and (r#>>'{cartons,missing}')::int = 201
    and jsonb_array_length(r#>'{cartons,not_scanned}') = 60, 'only the first 60 missing codes accompany full counters');
  perform fixture.check_ok(r#>>'{cartons,not_scanned,0,code}'='TEST-19901' and r#>>'{cartons,not_scanned,59,code}'='TEST-19960',
    'large load respects deterministic ordering');
  perform fixture.check_ok(octet_length(r::text) < 8000, 'small response regardless of load size');
end $$;
reset role;
update public.cargo_parcels set erbil_scanned_at=now() where load_id=fixture.id(3) and erbil_scanned_at is null;
set local role service_role;
select fixture.check_ok(public.gc_scan_load_progress(fixture.id(3),fixture.id(107))
  @> '{"cartons":{"in_erbil":20101,"complete":true,"missing":0,"not_scanned":[]},"load_cartons":{"lines_complete":1,"missing":0}}'::jsonb,
  'the last scan completes the item and load without truncation');
reset role;
rollback;
