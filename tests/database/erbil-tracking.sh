#!/usr/bin/env bash
# PGHOST=/local/socket PGDATABASE=gc_work_test001 bash tests/database/erbil-tracking.sh
# All fixtures, migrations and receipt writes share one rolled-back transaction.
set -euo pipefail
[[ "$PGHOST" == /* && "$PGDATABASE" =~ ^gc_work_test[0-9]*$ ]]
cd "$(dirname "$0")/.."
{
  cat <<'SQL'
\ir support/packing-fixture.sql
alter table public.cargo_load_items add column registered_in_erbil boolean not null default false,
  add column dubai_photos jsonb not null default '[]';
alter table public.cargo_loads add column registered_in_erbil boolean not null default false;
create schema gc_receiving;
create table gc_receiving.photo_waybills(reference text,path text,item_id uuid);
grant usage on schema gc_receiving to service_role;
grant select on gc_receiving.photo_waybills to service_role;
update cargo_load_items set customer_label=case when gc_code='GC-340' then 'A' else 'B' end;
SQL
  # Remove only the outer transaction boundaries. The local socket and
  # database-name checks inside staff-fixture.sql remain in force.
  sed -e '/^begin;$/d' -e '/^commit;$/d' ../supabase/migrations/{20261230195214_erbil_waybill_owner,20270101111835_erbil_tracking_progress}.sql
  cat <<'SQL'
create function fixture.pending(code text,term text default '',n int default 0,actor int default 8)
returns jsonb language sql stable as $$
  select public.gc_erbil_tracking_v1(fixture.id(actor),code,term,n)
$$;
set local role anon;
select fixture.denied($q$select fixture.pending('JTE30000000001')$q$,'42501','no public tracking lists');
set local role authenticated;
select fixture.denied($q$select fixture.pending('JTE30000000001')$q$,'42501','no direct app role');
set local role service_role;
select fixture.denied($q$select fixture.pending('JTE30000000001','',0,3)$q$,'gc_forbidden','Dubai cannot receive in Erbil');
select fixture.denied($q$select fixture.pending('JTE30000000001','',0,4)$q$,'gc_forbidden','finance cannot see labels');
select fixture.denied($q$select fixture.pending('JTE30000000001','',1)$q$,'gc_manifest_invalid','reject malformed pages');
select fixture.check_ok(fixture.pending('JTE30000000001','',0,7)->>'scope'='customer','operations at all branches can check Erbil');
reset role;
update staff set active=false where id=fixture.id(8);
select fixture.denied($q$select fixture.pending('JTE30000000001')$q$,'gc_forbidden','inactive staff excluded');
update staff set active=true,branch='dubai' where id=fixture.id(8);
select fixture.denied($q$select fixture.pending('JTE30000000001')$q$,'gc_forbidden','conflicting warehouse branch excluded');
update staff set branch='hawler' where id=fixture.id(8);
set local role service_role;
select fixture.check_ok(fixture.pending('JTE30000000001')->>'status'='receiving'
  and fixture.pending('JTE30000000001')->>'total'='7','customer code on another load is isolated');
select fixture.check_ok(fixture.pending('UNKNOWN') is null,'unknown code has no result');
select fixture.check_ok(fixture.pending('JTE30000000015')->>'total'='7'
  and fixture.pending('JTE30000000015')->>'missing'='7'
  and not exists(select from jsonb_array_elements(fixture.pending('JTE30000000015')->'rows') p
    where p->>'code' not between 'JTE30000000015' and 'JTE30000000021'),
  'two item types on one load, no second customer or other shipment');
select fixture.check_ok((select count(erbil_scanned_at)=0 from cargo_parcels),'lookups never record a receipt');
select fixture.pack(63,15,21,303);
update cargo_loads set status='shipped' where id=fixture.id(53);
select fixture.check_ok(fixture.pending('JTE30000000016')->>'outer_code'=b.code
  and fixture.pending(b.code)->>'total'='7' and fixture.pending(b.code)->>'missing'='7'
  and fixture.pending(b.code,b.code)->>'matches'='7','sealed carton exposes its seven members and outer label')
  from cargo_packed_cartons b where load_id=fixture.id(53);
select fixture.check_ok((public.cargo_erbil_scan_v2('JTE30000000016',fixture.id(8),null,null,null)->>'outer_required')::boolean,
  'reading an inner label cannot receive the carton');
select fixture.check_ok((public.cargo_erbil_scan_v2(b.code,fixture.id(8),null,null,null)->>'first_scan')::boolean,
  'receive the outer label once') from cargo_packed_cartons b where load_id=fixture.id(53);
select fixture.check_ok(fixture.pending('JTE30000000015')->>'scanned'='7'
  and fixture.pending('JTE30000000018')->>'missing'='0'
  and fixture.pending('JTE30000000016')->>'received_at' is not null,'packed members change together');

reset role;
insert into cargo_load_items(id,load_id,boxes,pieces,gc_code,directory_customer_id,item_type,customer_label)
values (fixture.id(80),fixture.id(54),5,15,'GC-340',fixture.id(71),'SHEIN','A'),
  (fixture.id(81),fixture.id(54),0,1,null,null,'Named','Same name'),
  (fixture.id(82),fixture.id(54),0,1,null,null,'Different','Same name');
insert into cargo_parcels(id,tracking_number,load_id,item_id,directory_customer_id,gc_code)
select fixture.id(400+n),'50000000'||lpad(n::text,5,'0'),i.load_id,i.id,i.directory_customer_id,i.gc_code
from generate_series(1,22) n join cargo_load_items i on i.id=fixture.id(case when n<=20 then 80 else 60+n end);
set local role service_role;
select fixture.check_ok(fixture.pending('5000000000021')->>'total'='1'
  and fixture.pending('5000000000021')->>'scope'='line','unlinked names do not merge');
select fixture.check_ok(fixture.pending('5000000000001')->>'total'='20'
  and fixture.pending('5000000000001')->>'missing'='20','5 boxes and 15 pieces have 20 waybills');
do $$ begin
  for n in 1..20 loop
    if n<>12 then perform public.cargo_erbil_scan_v2('50000000'||lpad(n::text,5,'0'),fixture.id(8),null,null,null); end if;
  end loop;
end $$;
select fixture.check_ok(fixture.pending('5000000000001')->>'scanned'='19'
  and fixture.pending('5000000000001')->>'missing'='1'
  and fixture.pending('5000000000001')#>>'{rows,0,code}'='5000000000012'
  and fixture.pending('5000000000012')->>'received_at' is null,'only the 12th parcel is still outstanding');
select fixture.check_ok(not (public.cargo_erbil_scan_v2('5000000000001',fixture.id(8),null,null,null)->>'first_scan')::boolean,
  'an already received label stays received');
select fixture.check_ok(fixture.pending('5000000000001')->>'missing'='1','duplicate did not change what remains');
select fixture.check_ok((public.cargo_erbil_scan_v2('5000000000012',fixture.id(8),null,null,null)->>'first_scan')::boolean,'last parcel');
select fixture.check_ok(fixture.pending('5000000000001')->'rows'='[]'::jsonb
  and fixture.pending('5000000000001')->>'scanned'='20','20 of 20');
reset role;
savepoint gaps;
insert into cargo_load_items(id,load_id,boxes,pieces,gc_code,directory_customer_id,item_type,customer_label)
values (fixture.id(83),fixture.id(54),2,0,'GC-340',fixture.id(71),'No barcode','A'),
       (fixture.id(84),fixture.id(54),0,1,'GC-340',fixture.id(71),'Unclear','A');
select fixture.check_ok(fixture.pending('5000000000001')->>'unlabelled'='2'
  and fixture.pending('5000000000001')->>'unknown'='1'
  and fixture.pending('5000000000001')->>'missing'='0','an unlabelled carton or an uncounted line cannot imply completion');
update cargo_load_items set pieces=16 where id=fixture.id(80);
select fixture.check_ok(fixture.pending('5000000000001')->>'unknown'='2','a declared extra piece is flagged without guessing a label');
update cargo_parcels set load_id=fixture.id(51) where tracking_number='5000000000002';
select fixture.check_ok(fixture.pending('5000000000001') is null,'one inconsistent load link invalidates the report');
rollback to gaps;
insert into cargo_parcels(id,tracking_number,load_id,item_id,directory_customer_id,gc_code)
select fixture.id(1000+n),'JTE3900'||lpad(n::text,7,'0'),i.load_id,i.id,i.directory_customer_id,i.gc_code
from generate_series(1,1000) n join cargo_load_items i on i.id=fixture.id(80);
set local role service_role;
select fixture.check_ok(fixture.pending('5000000000001')->>'missing'='1000'
  and fixture.pending('5000000000001','',975)#>>'{rows,24,code}'='JTE39000001000'
  and fixture.pending('5000000000001','0001000')->>'matches'='1','1000 labels with exact search and final page');
select fixture.check_ok((select count(distinct r->>'code')=1000 from generate_series(0,975,25) n
  cross join lateral jsonb_array_elements(fixture.pending('5000000000001','',n)->'rows') r),'no gaps or duplicate codes across 40 pages');
reset role;
update cargo_load_items set registered_in_erbil=true where id=fixture.id(80);
select fixture.check_ok(fixture.pending('5000000000001') is null,'Erbil-only registration excluded');
update cargo_load_items set registered_in_erbil=false where id=fixture.id(80);
update cargo_load_items set dubai_photos='[{"path":"private/photo.jpg"}]' where id=fixture.id(81);
insert into gc_receiving.photo_waybills values('5000000000001','private/photo.jpg',fixture.id(81));
select fixture.check_ok(fixture.pending('5000000000001') is null,'conflicting historical ownership is never guessed');
rollback;
SQL
} | psql -X -q -v ON_ERROR_STOP=1
