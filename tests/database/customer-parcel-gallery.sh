#!/usr/bin/env bash
# Use a disposable PostgreSQL via a local Unix socket. All data rolls back.
set -euo pipefail
[[ "$PGHOST" == /* && "$PGDATABASE" =~ ^gc_work_test[0-9]*$ ]]
cd "$(dirname "$0")/.."
{
  cat <<'SQL'
\ir support/packing-fixture.sql
alter table public.customer_directory add column code text;
alter table public.cargo_load_items add column created_at timestamptz default now(),
  add column dubai_photos jsonb not null default '[]',add column erbil_photos jsonb not null default '[]';
alter table public.cargo_parcels add column photo_path text;
create schema gc_receiving;
grant usage on schema gc_receiving to service_role;
update public.customer_directory set auth_user_id=case when id=fixture.id(71) then fixture.id(91) else fixture.id(92) end;
SQL
  # Exercise the real photo map without installing unrelated upload endpoints.
  sed -n '/^create table gc_receiving.photo_waybills/,/^\$\$;$/p' ../supabase/migrations/20261230180953_cargo_photo_waybills.sql
  sed '/^begin;$/d; /^commit;$/d' ../supabase/migrations/20270101134028_customer_parcel_gallery.sql
  cat <<'SQL'
create function fixture.photo(n int,load int default 51) returns text language sql immutable as $$
  select 'cargo/'||fixture.id(load)||'/dubai/2026-12-31/'||n||'.jpg'
$$;
create function fixture.gallery(mode text default 'all',find text default '',start_at int default 0)
returns jsonb language sql stable as $$
  select public.gc_customer_parcels_v1(fixture.id(91),fixture.id(71),mode,find,start_at)
$$;
update cargo_load_items set dubai_photos=jsonb_build_array(
  fixture.photo(1),jsonb_build_object('path',fixture.photo(2)),fixture.photo(3),fixture.photo(4),
  fixture.photo(5,52),'cargo/'||fixture.id(51)||'/../secret.jpg'),
  erbil_photos=jsonb_build_array(fixture.photo(6)) where id=fixture.id(61);
update cargo_parcels set photo_path=fixture.photo(1) where id=fixture.id(101);
insert into gc_receiving.photo_waybills(item_id,path,parcel_id,reference) values
  (fixture.id(61),fixture.photo(2),fixture.id(101),null),(fixture.id(61),fixture.photo(3),null,'REF-1234');
update cargo_load_items set dubai_photos=jsonb_build_array(fixture.photo(22,53)) where id=fixture.id(65);
update cargo_parcels set photo_path=fixture.photo(22,53) where id=fixture.id(122);
set local role anon;
select fixture.denied('select fixture.gallery()','42501','anonymous cannot see account');
select fixture.denied('select public.gc_invite_photo_counts_v1(null)','42501','anonymous cannot read invitation data');
set local role authenticated;
select fixture.denied('select fixture.gallery()','42501','customer cannot supply another user ID directly');
select fixture.denied('select public.gc_invite_photo_counts_v1(null)','42501','authenticated role cannot list invitation counts');
select fixture.denied('select * from gc_receiving.customer_photos_v1(null,false)','42501','photo helper private');
set local role service_role;
select fixture.check_ok(public.gc_customer_parcels_v1(fixture.id(92),fixture.id(71),'all','',0) is null,'wrong user');
select fixture.check_ok(public.gc_customer_parcels_v1(fixture.id(91),fixture.id(72),'all','',0) is null,'wrong directory');
select fixture.denied($q$select fixture.gallery('bad')$q$,'gc_invalid','no unknown mode');
select fixture.denied($q$select fixture.gallery('all','%',0)$q$,'gc_invalid','no wildcard');
select fixture.denied($q$select fixture.gallery('all','',1)$q$,'gc_invalid','only page boundaries');
select fixture.check_ok(fixture.gallery()->>'all'='21' and fixture.gallery()->>'pending'='21'
  and fixture.gallery('all','JTE30000000022')->>'matches'='0','all and search scoped to account across types and loads');
select fixture.check_ok(fixture.gallery()->>'photos'='5' and fixture.gallery('photos')::text not like '%secret%'
  and fixture.gallery('photos')::text not like '%/22.jpg%' and fixture.gallery('photos')::text not like '%/5.jpg%',
  'exclude foreign line from same load, path for different load and invalid path');
select fixture.check_ok(fixture.gallery('photos','JTE30000000001')->>'matches'='2'
  and fixture.gallery('all','JTE30000000001')->>'matches'='1'
  and fixture.gallery('all','JTE30000000001')#>>'{rows,0,path}'=fixture.photo(2),'two photos one parcel and newest cover');
select fixture.check_ok(fixture.gallery('photos','REF-1234')#>>'{rows,0,state}'='photo'
  and fixture.gallery('all','REF-1234')->>'matches'='0','reviewed caption is not a booked label');
select fixture.check_ok(public.gc_invite_photo_counts_v1(array[fixture.id(71)])
  =jsonb_build_object(fixture.id(71),jsonb_build_object('booked',2,'photos',6)),'invite check contains only own origin photo totals');
select fixture.check_ok(public.gc_invite_photo_counts_v1(array[fixture.id(72)])
  =jsonb_build_object(fixture.id(72),jsonb_build_object('booked',1,'photos',1)),'ready to review one first invitation');
select fixture.pack(63,15,21,303);
update cargo_loads set status='shipped' where id=fixture.id(53);
select fixture.check_ok(fixture.gallery('pending',code)->>'matches'='7','find seven members using carton code')
from cargo_packed_cartons where load_id=fixture.id(53);
select public.cargo_erbil_scan_v2(code,fixture.id(8),null,null,null) from cargo_packed_cartons where load_id=fixture.id(53);
select fixture.check_ok(fixture.gallery('scanned')->>'matches'='7' and fixture.gallery('pending')->>'matches'='14',
  'a carton arrival confirms every member once');
reset role;
update cargo_load_items set erbil_photos=jsonb_build_array(fixture.photo(22,53)) where id=fixture.id(63);
select fixture.check_ok(fixture.gallery('photos')::text not like '%/22.jpg%'
 and public.gc_invite_photo_counts_v1(array[fixture.id(72)])#>>array[fixture.id(72)::text,'booked']='0',
 'a copied path on a different customer in the same load is withheld from both, even across stages');
update cargo_load_items set erbil_photos='[]'::jsonb where id=fixture.id(63);
update cargo_parcels set erbil_scanned_at=now() where id=fixture.id(101);
select fixture.check_ok(fixture.gallery('photos','JTE30000000001')#>>'{rows,0,state}'='scanned'
 and fixture.gallery('scanned')->>'matches'='8','one scan updates both photos and one label');
update cargo_load_items set delivered_at=now() where id=fixture.id(61);
select fixture.check_ok(fixture.gallery('delivered')->>'matches'='7' and fixture.gallery('scanned')->>'matches'='7'
  and fixture.gallery('pending')->>'matches'='7','delivery is distinct from remaining arrivals');
update customer_directory set is_active=false where id=fixture.id(71);
select fixture.check_ok(fixture.gallery() is null,'inactive customer');
update customer_directory set is_active=true where id=fixture.id(71);
update cargo_parcels set directory_customer_id=fixture.id(72) where id=fixture.id(101);
select fixture.check_ok(fixture.gallery() is null,'inconsistent booking owner fails closed');
update cargo_parcels set directory_customer_id=fixture.id(71) where id=fixture.id(101);
update cargo_load_items set dubai_photos=(select jsonb_agg(fixture.photo(i,52)) from generate_series(1001,2000)i)
  where id=fixture.id(62);
insert into cargo_parcels(id,tracking_number,item_id,load_id,directory_customer_id,gc_code,photo_path)
  select fixture.id(4000+n),'JTE-LARGE-'||n,fixture.id(62),fixture.id(52),fixture.id(71),'GC-340',fixture.photo(n,52)
  from generate_series(1001,2000)n;
set local role service_role;
select fixture.check_ok(fixture.gallery('photos','JTE-LARGE-')->>'matches'='1000'
  and jsonb_array_length(fixture.gallery('photos','JTE-LARGE-',984)->'rows')=16
  and fixture.gallery('photos','JTE-LARGE-',984)#>>'{rows,15,tracking}'='JTE-LARGE-1001',
  '1000 paired photos and 16 on last page');
select fixture.check_ok(fixture.gallery('all','JTE-LARGE-',24)#>>'{rows,0,tracking}'='JTE-LARGE-1025'
  and fixture.gallery('all','JTE-LARGE-',24)#>>'{rows,0,path}'=fixture.photo(1025,52),'stable pages with matching labels');
rollback;
SQL
} | psql -X -q -v ON_ERROR_STOP=1
