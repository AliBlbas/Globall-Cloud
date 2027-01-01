-- Run with psql from tests on a disposable local PostgreSQL 17 cluster.
\ir support/loads-fixture.sql
\ir ../supabase/migrations/20261218135203_warehouse_scan_review.sql
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261229180703_cargo_photo_batches.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261230180953_cargo_photo_waybills.sql`
:m
-- Same origin marker as 20261225211728_erbil_load_registration.sql.
alter table public.cargo_loads add column registered_in_erbil boolean not null default false;
alter table public.cargo_load_items add column registered_in_erbil boolean not null default false;
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261230195214_erbil_waybill_owner.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20270101003512_cargo_piece_split_and_named_photos.sql`
:m
grant insert on public.staff_activity_log to service_role;
alter table public.customer_directory add column if not exists code text;
-- SELECT FOR SHARE on a customer uses the existing service role's lock rights.
grant update on public.customer_directory to service_role;
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20270101154248_dubai_photo_review.sql`
:m
insert into customer_directory(id,gc_code,name) values
  (fixture.id(71),'GC-340','Example'), (fixture.id(72),'GC-168','Second');
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20270101134028_customer_parcel_gallery.sql`
:m
update customer_directory set auth_user_id=case when id=fixture.id(71) then fixture.id(81) else fixture.id(82) end;
insert into public.cargo_loads(id,load_code,origin,mode,billing_unit,status,created_by) values
  (fixture.id(91),'91','dubai','land','kg','shipped',fixture.id(3)),
  (fixture.id(92),'92','dubai','land','kg','receiving',fixture.id(3)),
  (fixture.id(93),'93','china','air','kg','receiving',fixture.id(5));
create function fixture.img(n int,l int default 91) returns text language sql immutable as $$
  select 'cargo/'||fixture.id(l)||'/dubai/2026-12-30/'||n||'-item.jpg'
$$;
insert into public.cargo_load_items(id,load_id,directory_customer_id,gc_code,customer_label,item_type,boxes,pieces,weight_kg,rate_usd_per_kg,dubai_photos) values
  (fixture.id(11),fixture.id(91),fixture.id(71),'GC-340','Example','SHEIN',5,15,20,1.75,
    jsonb_build_array(jsonb_build_object('path',fixture.img(1)),fixture.img(2),fixture.img(3),fixture.img(4),fixture.img(5),fixture.img(6),fixture.img(7))),
  (fixture.id(12),fixture.id(91),fixture.id(72),'GC-168','Second','SHEIN',1,1,null,null,jsonb_build_array(fixture.img(8))),
  (fixture.id(13),fixture.id(92),null,null,'Shop','SHEIN',0,1,null,null,jsonb_build_array(fixture.img(9,92))),
  (fixture.id(14),fixture.id(93),fixture.id(71),'GC-340','Example','SHEIN',1,3,null,null,jsonb_build_array(fixture.img(10,93)));
insert into public.cargo_parcels(id,tracking_number,item_id,load_id,directory_customer_id,gc_code,photo_path) values
  (fixture.id(101),'JTE30000000001',fixture.id(11),fixture.id(91),fixture.id(71),'GC-340',fixture.img(1)),
  (fixture.id(102),'JTE30000000002',fixture.id(11),fixture.id(91),fixture.id(71),'GC-340',null),
  (fixture.id(103),'JTE30000000003',fixture.id(12),fixture.id(91),fixture.id(72),'GC-168',null);
insert into public.cargo_prealerts(tracking_number,directory_customer_id) values('JTE30000000009',fixture.id(72));
insert into gc_receiving.photo_waybills(item_id,path,reference) values
 (fixture.id(11),fixture.img(2),'LEGACY-02'),(fixture.id(12),fixture.img(8),'OTHER-08');
-- One historical pair predates the claim triggers. Keep the load out of
-- scope until we test explicit linking. New duplicates must stay impossible.
insert into public.cargo_loads(id,load_code,origin,mode,billing_unit,status,created_by,registered_in_erbil)
  values (fixture.id(94),'94','dubai','land','kg','shipped',fixture.id(3),true);
insert into public.cargo_load_items(id,load_id,directory_customer_id,gc_code,customer_label,item_type,boxes,pieces,dubai_photos)
  values (fixture.id(15),fixture.id(94),fixture.id(72),'GC-168','Second','SHEIN',0,1,jsonb_build_array(fixture.img(12,94)));
insert into public.cargo_parcels(id,tracking_number,item_id,load_id,directory_customer_id,gc_code)
  values (fixture.id(105),'SAME-LEGACY',fixture.id(15),fixture.id(94),fixture.id(72),'GC-168');
insert into gc_receiving.photo_waybills(item_id,path,reference)
  values (fixture.id(15),fixture.img(12,94),'SAME-LEGACY');
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261231083547_cargo_waybill_claims.sql`
:m
create function fixture.line(num int default 11,l int default 91) returns jsonb language sql as $$
  select public.cargo_dubai_photo_review_v1(fixture.id(3),fixture.id(l),fixture.id(num))#>'{lines,0}'
$$;
create function fixture.change(n int,code text,num int default 11,l int default 91) returns jsonb language sql as $$
  select jsonb_build_object('index',n,'path',e->'path','before',e->'before','tracking',code)
    from jsonb_array_elements(fixture.line(num,l)->'entries') e where e->>'index'=n::text
$$;
create function fixture.step(changes jsonb,plan jsonb default null,meta jsonb default null,
  actor int default 3,num int default 11,l int default 91) returns jsonb language sql as $$
  select public.cargo_check_dubai_photos_v1(fixture.id(actor),fixture.id(l),fixture.id(num),
    coalesce(meta,fixture.line(num,l)-'entries'),changes,plan)
$$;
set local role anon;
select fixture.denied('select public.cargo_dubai_photo_review_v1(null,null,null)','42501','no anonymous photo listing');
select fixture.denied('select public.cargo_check_dubai_photos_v1(null,null,null,null,null,null)','42501','no anonymous commit');
set local role authenticated;
select fixture.denied('select public.cargo_dubai_photo_review_v1(null,null,null)','42501','no direct listing');
select fixture.denied('select public.cargo_check_dubai_photos_v1(null,null,null,null,null,null)','42501','no direct check');
set local role service_role;
select fixture.denied('select public.cargo_dubai_photo_review_v1(fixture.id(8),null,null)','gc_forbidden','Erbil cannot read Dubai review');
select fixture.denied('select public.cargo_dubai_photo_review_v1(fixture.id(5),null,null)','gc_forbidden','another origin cannot read');
select fixture.check_ok(public.cargo_dubai_photo_review_v1(fixture.id(1),null,null) @>
  '{"total":9,"linked":1,"refs":2,"missing":6,"blocked":0,"matches":0}', 'real physical links, captions, no code, shipped loads');
select fixture.check_ok(public.cargo_dubai_photo_review_v1(fixture.id(3),fixture.id(91),null)::text not like '%cargo/%'
  and fixture.line(14,93) is null,'no paths in overview or entry for another origin');
select fixture.check_ok(fixture.line()#>>'{entries,0,index}'='1' and fixture.line()#>>'{entries,0,before}'='LEGACY-02',
  'original indexes retained across linked photos');
select fixture.check_ok(fixture.step(jsonb_build_array(fixture.change(2,'JTE30000000003')))->>'conflict'='2','other GC blocked');
select fixture.check_ok(fixture.step(jsonb_build_array(fixture.change(2,'JTE30000000009')))->>'conflict'='2','foreign prealert blocked');
select fixture.check_ok(fixture.step(jsonb_build_array(fixture.change(2,'OTHER-08')))->>'conflict'='2','another caption blocked');
select fixture.denied($q$select fixture.step(jsonb_build_array(fixture.change(1,'LEGACY-02')))$q$,'cargo_photo_changed','reference alone cannot become a booking');
select fixture.denied($q$select fixture.step(jsonb_build_array(fixture.change(2,'GC-340')))$q$,'cargo_photo_invalid','GC is never a waybill');
select fixture.denied($q$select fixture.step(jsonb_build_array(fixture.change(2,'SAFE-02'),fixture.change(2,'SAFE-03')))$q$,'cargo_photo_invalid','no duplicate index');
select fixture.denied($q$select fixture.step(jsonb_build_array(fixture.change(2,'SAFE-04')||jsonb_build_object('path',fixture.img(8))))$q$,
  'cargo_photo_changed','no forged photo path');
select fixture.denied($q$select fixture.step(jsonb_build_array(fixture.change(2,'SAFE-04')),null,'{}')$q$,
  'cargo_photo_changed','stale owner or changed load');
select fixture.denied($q$select fixture.step(jsonb_build_array(fixture.change(2,'SAFE-04')),null,null,8)$q$,
  'gc_forbidden','read and save both check branch');
reset role;
create temp table evidence as select fixture.line()-'entries' as meta, jsonb_build_array(
  fixture.change(2,'JTE30000000001'),fixture.change(3,'JTE30000000002'),fixture.change(4,'OLD-5555'),fixture.change(5,'OLD-5555')) as changes;
alter table evidence add column plan jsonb;
grant select,update on evidence to service_role;
set local role service_role;
update evidence set plan=fixture.step(changes)->'plan';
select fixture.check_ok(plan#>>'{0,repeated}'='true' and plan#>>'{0,parcel}'=fixture.id(101)::text
  and plan#>>'{1,repeated}'='false' and plan#>>'{1,parcel}'=fixture.id(102)::text
  and plan#>>'{2,repeated}'='true' and plan#>>'{2,parcel}' is null and fixture.line()->>'missing'='5',
  'preview checks each photo without writing') from evidence;
select fixture.denied($q$select fixture.step(changes,'[]',meta) from evidence$q$,'cargo_photo_changed','never accept a changed plan');
select fixture.check_ok(fixture.step(changes,plan,meta)->>'saved'='4','one reviewed save on a dispatched load') from evidence;
select fixture.check_ok(fixture.line() @> '{"missing":1,"refs":3,"linked":3}', 'multiple images of one physical parcel retain it');
select fixture.denied($q$select fixture.step(changes,plan,meta) from evidence$q$,'cargo_photo_changed','no replay after lost response');
select fixture.check_ok(public.cargo_waybill_owner_v1(fixture.id(8),'OLD-5555') @> '{"gc_code":"GC-340","booked":false}',
  'Erbil identifies a reference without a check-in');
reset role;
select fixture.check_ok((select count(*)=4 from public.cargo_parcels) and
  (select boxes=5 and pieces=15 and amount_usd=35 and weight_kg=20 and payment_status='unpaid' from cargo_load_items where id=fixture.id(11))
  and (select status='shipped' from public.cargo_loads where id=fixture.id(91))
  and (select count(*)=0 from customer_notifications)
  and (select count(*)=1 and bool_and(details not like '%cargo/%') from staff_activity_log where action='cargo.photo_tags'),
  'no changes to pieces, boxes, money, shipments, notifications or paths in audit');
-- The same customer gallery used by the previous release shows only the
-- intended owner's evidence (seven Dubai and one China photo). Captions do not enter arrival counts.
set local role service_role;
select fixture.check_ok(public.gc_customer_parcels_v1(fixture.id(81),fixture.id(71),'photos','OLD-5555',0)
  @> '{"all":2,"photos":8,"pending":2,"scanned":0,"matches":2,"rows":[{"state":"photo","tracking":"OLD-5555"}]}',
  'two historical photos searchable in the correct account, still two booked parcels');
select fixture.check_ok(public.gc_customer_parcels_v1(fixture.id(82),fixture.id(72),'photos','OLD-5555',0)->>'matches'='0'
  and public.gc_customer_parcels_v1(fixture.id(82),fixture.id(71),'photos','OLD-5555',0) is null,
  'another customer cannot see or search the repaired links');
select fixture.check_ok(public.gc_customer_parcels_v1(fixture.id(81),fixture.id(71),'photos','JTE30000000002',0)
  @> '{"matches":1,"rows":[{"state":"pending","tracking":"JTE30000000002"}]}',
  'existing carrier with image still pending in customer portal');
reset role;
-- Old captions can be corrected without touching previously bound photos.
update evidence set meta=fixture.line()-'entries',changes=jsonb_build_array(fixture.change(1,'UPDATED-001'));
set local role service_role;
update evidence set plan=fixture.step(changes)->'plan';
select fixture.check_ok(fixture.step(changes,plan,meta)->>'saved'='1','correct an existing unbound reference') from evidence;
select fixture.check_ok(fixture.line()#>>'{entries,0,before}'='UPDATED-001' and fixture.line()->>'linked'='3',
  'only the chosen reference was replaced');
reset role;
-- If a carrier is registered while looking at the preview, the photo can
-- only be linked after a fresh review acknowledges that it is now booked.
update evidence set meta=fixture.line()-'entries',changes=jsonb_build_array(fixture.change(6,'JTE30000000004'));
update evidence set plan=fixture.step(changes)->'plan';
insert into public.cargo_parcels(id,tracking_number,item_id,load_id,directory_customer_id,gc_code)
  values (fixture.id(104),'JTE30000000004',fixture.id(11),fixture.id(91),fixture.id(71),'GC-340');
set local role service_role;
select fixture.denied($q$select fixture.step(changes,plan,meta) from evidence$q$,'cargo_photo_changed','carrier added after preview');
select fixture.check_ok(fixture.line()->>'missing'='1','no write upon stale confirmation');
reset role;
select fixture.denied($q$insert into public.cargo_parcels(id,tracking_number,item_id,load_id,directory_customer_id,gc_code)
  values (fixture.id(106),'UPDATED-001',fixture.id(11),fixture.id(91),fixture.id(71),'GC-340')$q$,
  'cargo_parcel_duplicate','a reference cannot be counted as another physical piece');
update public.cargo_loads set registered_in_erbil=false where id=fixture.id(94);
select fixture.check_ok(fixture.line(15,94)->>'matches'='1','legacy reference with an existing booking');
update evidence set meta=fixture.line(15,94)-'entries',changes=jsonb_build_array(fixture.change(0,'SAME-LEGACY',15,94));
set local role service_role;
update evidence set plan=fixture.step(changes,null,meta,3,15,94)->'plan';
select fixture.check_ok(fixture.step(changes,plan,meta,3,15,94)->>'saved'='1','explicitly link same caption to existing carrier') from evidence;
select fixture.check_ok(fixture.line(15,94) @> '{"linked":1,"matches":0,"refs":0,"missing":0}'
  and public.cargo_dubai_photo_review_v1(fixture.id(3),fixture.id(94),null)->'lines'='[]'::jsonb,
  'refresh excludes linked photo from queue');
reset role;
update evidence set meta=fixture.line(13,92)-'entries',changes=jsonb_build_array(fixture.change(0,'SHOP-01',13,92));
set local role service_role;
update evidence set plan=fixture.step(changes,null,meta,3,13,92)->'plan';
select fixture.check_ok(fixture.step(changes,plan,meta,3,13,92)->>'saved'='1','named customer with no account') from evidence;
select fixture.check_ok(fixture.line(13,92) @> '{"missing":0,"refs":1,"linked":0,"gc_code":null,"name":"Shop"}'
  and public.gc_customer_parcels_v1(fixture.id(81),fixture.id(71),'photos','SHOP-01',0)->>'matches'='0',
  'walk-in reference stays with its line and does not appear in a GC account');
reset role;
update cargo_load_items set erbil_photos=jsonb_build_array(fixture.img(7)) where id=fixture.id(12);
select fixture.check_ok(fixture.line() @> '{"missing":0,"blocked":1}' and fixture.line()::text not like '%'||fixture.img(7)||'%',
  'reused path also on another account is not signable');
update cargo_load_items set erbil_photos='[]',delivery_photos=jsonb_build_array(fixture.img(7)) where id=fixture.id(12);
select fixture.check_ok(fixture.line() @> '{"missing":0,"blocked":1}' and fixture.line()::text not like '%'||fixture.img(7)||'%',
  'handover copy of another account also blocks signing');
update cargo_load_items set dubai_photos=jsonb_build_array(fixture.img(9,91),'cargo/'||fixture.id(92)||'/../oops.jpg')
  where id=fixture.id(13);
select fixture.check_ok(fixture.line(13,92) @> '{"blocked":2,"missing":0,"refs":0,"entries":null}',
  'wrong load path and invalid path cannot be signed');
update cargo_load_items set registered_in_erbil=true where id=fixture.id(13);
select fixture.check_ok(fixture.line(13,92) is null,'Erbil registrations excluded');
-- Exercise actual SQL, including the end of a 1,000-photo archive. The
-- server signs only the currently selected page in the handler tests.
insert into public.cargo_load_items(id,load_id,directory_customer_id,gc_code,customer_label,item_type,boxes,pieces,dubai_photos)
  select fixture.id(16),fixture.id(92),null,null,'Shop 2','SHEIN',5,995,
    jsonb_agg(fixture.img(n,92) order by n) from generate_series(101,1100) n;
select fixture.check_ok(fixture.line(16,92) @> '{"total":1000,"missing":1000,"blocked":0}'
  and public.cargo_dubai_photo_review_v1(fixture.id(3),fixture.id(92),null)::text not like '%cargo/%',
  'a thousand photos have no URLs or paths in the overview');
update evidence set meta=fixture.line(16,92)-'entries',changes=(select jsonb_agg(jsonb_build_object(
  'index',f->'index','path',f->'path','before',null,'tracking','ARCHIVE-'||(f->>'index')) order by (f->>'index')::int)
  from jsonb_array_elements(fixture.line(16,92)->'entries') f where (f->>'index')::int>=988);
set local role service_role;
update evidence set plan=fixture.step(changes,null,meta,3,16,92)->'plan';
select fixture.denied($q$select fixture.step(changes||jsonb_build_array(fixture.change(0,'TOO-MANY',16,92)),null,meta,3,16,92)
  from evidence$q$,'cargo_photo_invalid','review has a hard twelve-photo limit per confirmation');
select fixture.check_ok(fixture.step(changes,plan,meta,3,16,92)->>'saved'='12','save twelve of a thousand photos in one transaction') from evidence;
select fixture.check_ok(fixture.line(16,92) @> '{"total":1000,"missing":988,"refs":12,"linked":0}'
  and fixture.line(16,92)#>>'{entries,999,before}'='ARCHIVE-999' and
  (select boxes=5 and pieces=995 from public.cargo_load_items where id=fixture.id(16)),
  'last photo has the right number while physical counts are untouched');
reset role;
update customer_directory set is_active=false where id=fixture.id(71);
select fixture.check_ok(fixture.line() is null,'inactive directory entry cannot be reviewed');
update cargo_loads set status='closed' where id=fixture.id(91);
select fixture.check_ok(fixture.line(12) is null,'closed loads excluded');
rollback;
