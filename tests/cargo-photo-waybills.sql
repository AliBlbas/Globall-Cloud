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
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261231083547_cargo_waybill_claims.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20270101003512_cargo_piece_split_and_named_photos.sql`
:m
grant insert on public.staff_activity_log to service_role;
insert into public.customer_directory(id,gc_code,name) values
  (fixture.id(71),'GC-340','A'),(fixture.id(72),'GC-342','B');
insert into public.cargo_loads(id,load_code,origin,mode,billing_unit,status,created_by) values
  (fixture.id(91),'91','dubai','land','kg','receiving',fixture.id(3));
insert into public.cargo_prealerts(tracking_number,directory_customer_id) values
  ('JTE300529800002',fixture.id(71)),('JTE300529800003',fixture.id(72));

create function fixture.photo(n int) returns jsonb language sql as $$
  select jsonb_build_object('path','cargo/'||fixture.id(91)::text||'/dubai/2026-12-29/'||fixture.id(n)::text||'-pic.jpg',
    'at','2026-12-29T12:30:00.000Z');
$$;
create function fixture.intake(k int, tracks text[], qty int, actor int default 3, staged boolean default false,
  named text default null, cartons int default 0)
returns jsonb language plpgsql as $$
declare
  b jsonb;
  a jsonb;
  pics jsonb;
  n int := cardinality(tracks);
  review jsonb := '{"reason":"manual"}';
begin
  b := jsonb_build_object('photo_key',repeat('a',64),'origin','dubai','received_on','2026-12-29',
    'customer_id',fixture.id(71),'gc_code','GC-340','label','A','item_type','SHEIN','tracking',tracks[1],
    'boxes',0,'pieces',qty,'photo_pieces',true,'weight',1,'cbm',null,'carrier',null,'read_method','manual','stickers',false,'review',review);
  a := jsonb_build_object('p_customer_id',fixture.id(71),'p_gc_code','GC-340','p_label','A','p_item_type','SHEIN',
    'p_boxes',0,'p_pieces',qty,'p_dubai_weight_kg',1,'p_cbm',null,'p_received_on','2026-12-29','p_rate_usd_per_kg',3,
    'p_tracking',tracks[1],'p_carrier',null,'p_read_method','manual','p_review',review,'p_prealert_id',null,'p_confirmed',false);
  if named is not null then
    b := b || jsonb_build_object('customer_id',null,'gc_code',null,'label',named,'named_customer',true);
    a := a || jsonb_build_object('p_customer_id',null,'p_gc_code',null,'p_label',named);
  end if;
  if cartons<>0 then
    b := b || jsonb_build_object('boxes',cartons,'photo_split',true);
    a := a || jsonb_build_object('p_boxes',cartons);
  end if;
  if staged then
    for j in 0..(n-1)/8 loop
      select jsonb_agg(fixture.photo(k+i) order by i) into pics from generate_series(j*8+1,least(n,j*8+8)) i;
      perform public.cargo_photo_stage_v1(fixture.id(k),fixture.id(actor),fixture.id(91),b,n,j*8,pics);
    end loop;
    pics := null;
  else
    select jsonb_agg(fixture.photo(k+i) order by i) into pics from generate_series(1,n) i;
  end if;
  return public.cargo_receive_photo_links_v1(fixture.id(k),fixture.id(actor),fixture.id(91),b,n,a,pics,to_jsonb(tracks));
end; $$;
create function fixture.split(cartons int, units int, actor int default 3, expected timestamptz default null)
returns jsonb language sql as $$
  select public.cargo_split_units_v1(fixture.id(actor),i.load_id,i.id,coalesce(expected,i.updated_at),cartons,units)
    from public.cargo_load_items i;
$$;
set local role anon;
select fixture.denied('select public.cargo_split_units_v1(null,null,null,null,0,1)','42501','no anonymous count changes');
select fixture.denied('select public.cargo_waybill_owner_v1(null,null)','42501','no anonymous lookup');
select fixture.denied('select public.cargo_photo_conflict_v1(null,null)','42501','no customer or parcel lookup for anonymous visitors');
select fixture.denied('select public.cargo_receive_photo_links_v1(null,null,null,null,null,null,null,null)','42501','no anonymous bookings');
set local role authenticated;
select fixture.denied('select public.cargo_split_units_v1(null,null,null,null,0,1)','42501','no direct count changes');
select fixture.denied('select public.cargo_waybill_owner_v1(null,null)','42501','no direct lookup even when signed in');
select fixture.denied('select public.cargo_photo_conflict_v1(null,null)','42501','no direct preflight');
select fixture.denied('select public.cargo_receive_photo_links_v1(null,null,null,null,null,null,null,null)','42501','no direct bookings');
select fixture.denied('select public.cargo_erbil_photo_links_v1(null,null,null,null,null,null)','42501','no direct arrival uploads');
select fixture.denied('select public.cargo_photo_waybills_v1(null)','42501','private paths unavailable to browser');
select fixture.denied('select public.cargo_tag_photos_v1(null,null,null,null,null,null)','42501','no direct photo edits');
select fixture.denied('select * from gc_receiving.photo_waybills','42501','no direct reference access');
set local role service_role;
select fixture.denied($q$select fixture.intake(100,array['JTE300529800001','JTE300529800002'],1)$q$,
 'cargo_photo_quantity','no implicit extra parcels');
select fixture.denied($q$select fixture.intake(100,array['JTE300529800001','JTE300529800002'],2,5)$q$,
 'cargo_invalid_staff','no cross-branch booking');
select fixture.denied($q$select fixture.intake(100,array['JTE300529800001','JTE300529800003'],2)$q$,
 'cargo_photo_other','another customer prealert prevents whole intake');
select fixture.check_ok(not exists(select 1 from public.cargo_load_items),'no partial goods');
savepoint new_customer;
select fixture.check_ok((fixture.intake(500,array(select 'JTE3000'||lpad(i::text,8,'0') from generate_series(1,20) i),20,3,true)
  ->>'replayed')='false','20 different tracking numbers received');
select fixture.check_ok((select count(*)=1 and bool_and(pieces=20 and boxes=0 and directory_customer_id=fixture.id(71)
  and jsonb_array_length(dubai_photos)=20 and dubai_weight_kg=1) from public.cargo_load_items),'one customer line with 20 pieces and photos');
select fixture.check_ok((select count(*)=20 and count(distinct p.id)=20 and bool_and(p.directory_customer_id=fixture.id(71)
  and w.path=fixture.photo(500+i)->>'path' and p.photo_path=w.path)
  from generate_series(1,20) i join public.cargo_parcels p on p.tracking_number='JTE3000'||lpad(i::text,8,'0')
  join gc_receiving.photo_waybills w on w.parcel_id=p.id and w.item_id=p.item_id),'every actual parcel has exactly its corresponding picture');
select fixture.check_ok((fixture.intake(500,array(select 'JTE3000'||lpad(i::text,8,'0') from generate_series(1,20) i),20,3,true)
  ->>'replayed')='true','20 waybills are not received twice on replay');
\ir support/cargo-whatsapp.sql
select fixture.denied('select fixture.split(5,15,5)','cargo_invalid_staff','other branch cannot change the split');
select fixture.denied('select fixture.split(5,20)','cargo_photo_quantity','boxes cannot inflate the total');
select fixture.denied('select fixture.split(5,14)','cargo_photo_quantity','no dropped pieces');
select fixture.denied('select fixture.split(-1,21)','cargo_photo_quantity','no negative counts');
select fixture.denied($q$select fixture.split(5,15,3,'2000-01-01T00:00:00Z')$q$,'cargo_split_changed','stale edit rejected');
select fixture.check_ok(fixture.split(5,15) @> '{"boxes":5,"pieces":15}'::jsonb,'five boxes replace five of twenty pieces');
select fixture.check_ok(fixture.split(5,15) @> '{"boxes":5,"pieces":15}'::jsonb,'same split is safe to repeat');
reset role;
select fixture.check_ok((select count(*)=1 from public.staff_activity_log where action='cargo.split_units'),'one audited change');
set local role service_role;
select fixture.check_ok((select boxes=5 and pieces=15 and directory_customer_id=fixture.id(71)
  and jsonb_array_length(dubai_photos)=20 and dubai_weight_kg=1 from public.cargo_load_items)
  and (select count(*)=20 and bool_and(w.path=p.photo_path) from gc_receiving.photo_waybills w
    join public.cargo_parcels p on p.id=w.parcel_id),'editing preserves owner, links and weight');
select fixture.check_ok((fixture.intake(500,array(select 'JTE3000'||lpad(i::text,8,'0') from generate_series(1,20) i),20,3,true)
  ->>'replayed')='true' and (select boxes=5 and pieces=15 from public.cargo_load_items),'replay keeps the manual split');
reset role;
select public.gc_dispatch_with_reason_v1(fixture.id(91),fixture.id(1),1,'Historical fixture for counts');
set local role service_role;
select fixture.denied('select fixture.split(0,20)','cargo_load_not_receiving','no changes after dispatch');
rollback to new_customer;
select fixture.denied($q$select fixture.intake(600,array['NAMED01','NAMED02'],1,3,false,'  ',1)$q$,
  'cargo_photo_other','name cannot be blank');
select fixture.denied($q$select fixture.intake(600,array['NAMED01','JTE300529800002'],2,3,false,'Walk in')$q$,
  'cargo_photo_other','no-code intake cannot take an account prealert');
select fixture.denied($q$select fixture.intake(600,array['NAMED01','NAMED02'],2,3,false,'Walk in',1)$q$,
  'cargo_photo_quantity','mixed numbers must equal different waybills');
select fixture.check_ok(not exists(select 1 from public.cargo_load_items),'rejected name leaves no goods');
select fixture.check_ok((fixture.intake(600,array['NAMED01','NAMED02','NAMED01'],1,3,false,'Walk in',1)
  ->>'replayed')='false','two named parcels, three photos, one box');
select fixture.check_ok((select count(*)=1 and bool_and(pieces=1 and boxes=1 and gc_code is null and directory_customer_id is null
  and customer_label='Walk in' and jsonb_array_length(dubai_photos)=3) from public.cargo_load_items)
  and (select count(*)=2 and bool_and(directory_customer_id is null and gc_code is null) from public.cargo_parcels)
  and (select count(*)=3 from gc_receiving.photo_waybills),'name-only receipt keeps every label with no account');
select fixture.check_ok(public.cargo_waybill_owner_v1(fixture.id(8),'NAMED02') @>
  '{"tracking":"NAMED02","customer_label":"Walk in","booked":true}'::jsonb,'Erbil can identify a named parcel');
select fixture.check_ok(fixture.split(0,2) @> '{"boxes":0,"pieces":2}'::jsonb,'can change a named receipt back to pieces');
rollback to new_customer;
select fixture.check_ok((fixture.intake(700,array(select 'WALKIN'||i from generate_series(1,20) i),15,3,true,'کۆمپانیای نموونە',5)
  ->>'replayed')='false','named multi-part intake with edited split');
select fixture.check_ok((select count(*)=1 and bool_and(boxes=5 and pieces=15 and gc_code is null
  and directory_customer_id is null and customer_label='کۆمپانیای نموونە') from public.cargo_load_items)
  and (select count(*)=20 from gc_receiving.photo_waybills),'all twenty named parcels committed with the requested split');
rollback to new_customer;
select fixture.check_ok((fixture.intake(1000,array(select '500'||lpad(i::text,11,'0') from generate_series(1,1000) i),1000,3,true)
  ->>'replayed')='false','1000 distinct iMile pieces');
select fixture.check_ok((select pieces=1000 and boxes=0 and jsonb_array_length(dubai_photos)=1000 from public.cargo_load_items)
  and (select count(*)=1000 and count(distinct w.path)=1000 and bool_and(w.path=p.photo_path)
  from public.cargo_parcels p join gc_receiving.photo_waybills w on w.parcel_id=p.id),'the last upload part and every prior one are linked');
select fixture.check_ok(public.cargo_waybill_owner_v1(fixture.id(8),'50000000001000') =
  '{"tracking":"50000000001000","load_code":"91","gc_code":"GC-340","customer_label":"A","item_type":"SHEIN","origin":"dubai","booked":true}'::jsonb,
  'Erbil identifies the thousandth waybill, no private paths, phone or costs');
select fixture.denied($q$select public.cargo_waybill_owner_v1(fixture.id(3),'50000000001000')$q$,'cargo_invalid_staff','origin-only staff cannot use Erbil lookup');
select fixture.denied($q$select public.cargo_waybill_owner_v1(fixture.id(8),'')$q$,'cargo_photo_invalid','empty labels are not a listing');
select fixture.check_ok((select bool_and(coalesce(
  public.cargo_waybill_owner_v1(fixture.id(8),p.tracking_number) @>
    jsonb_build_object('gc_code','GC-340','tracking',p.tracking_number,'booked',true),false))
  from public.cargo_parcels p),'every one of 1000 numbers identifies the same customer');
select fixture.check_ok((select count(*)=1000 and bool_and(erbil_scanned_at is null) from public.cargo_parcels),'no scan writes');
reset role;
update public.cargo_load_items set registered_in_erbil=true;
set local role service_role;
select fixture.check_ok(public.cargo_waybill_owner_v1(fixture.id(8),'50000000001000') is null,
  'a local Erbil entry cannot impersonate an origin booking');
rollback to new_customer;
release savepoint new_customer;
select fixture.intake(100,array['JTE300529800001','JTE300529800002','JTE300529800001'],2) as receipt \gset
select fixture.check_ok((select boxes=0 and pieces=2 and dubai_weight_kg=1 and jsonb_array_length(dubai_photos)=3
  from public.cargo_load_items),'three photos two parcels one weight');
select fixture.check_ok((select count(*)=2 from public.cargo_parcels),'one row per distinct tracking');
select fixture.check_ok(public.cargo_photo_conflict_v1(fixture.id(71),'["JTE300529800099","JTE300529800003"]')
  = '{"index":1,"duplicate":false}'::jsonb,'preflight identifies second photo, not another customer');
select fixture.check_ok(public.cargo_photo_conflict_v1(fixture.id(71),'["JTE300529800099","JTE300529800002"]')
  = '{"index":1,"duplicate":true}'::jsonb,'preflight identifies second duplicate photo');
select fixture.check_ok((select status='received' from public.cargo_prealerts where tracking_number='JTE300529800002'),
  'the second prealert matched too');
select fixture.check_ok((select public.cargo_photo_waybills_v1(id)->(fixture.photo(103)->>'path')->>'tracking'='JTE300529800001'
  from public.cargo_load_items),'repeated view points at first parcel');
select fixture.denied($q$select fixture.intake(150,array['JTE300529800005','JTE300529800002'],2)$q$,
 'cargo_parcel_duplicate','duplicate in subsequent position rolls back');
select fixture.check_ok((fixture.intake(200,array_fill('JTE300529800010'::text,array[20]),1,3,true)->>'replayed')='false','20 photos staged');
select fixture.check_ok((fixture.intake(200,array_fill('JTE300529800010'::text,array[20]),1,3,true)->>'replayed')='true','commit replay');
select fixture.check_ok((select boxes=0 and pieces=3 and dubai_weight_kg=2 and jsonb_array_length(dubai_photos)=23 from public.cargo_load_items),
 'retries, duplicate numbers and merged batches leave exact quantities');
update public.cargo_parcels set tracking_number='JTE300529800007' where tracking_number='JTE300529800001';
select fixture.check_ok((select public.cargo_photo_waybills_v1(id)->(fixture.photo(103)->>'path')->>'tracking'='JTE300529800007'
    from public.cargo_load_items),'correction follows the parcel id');
delete from public.cargo_parcels where tracking_number='JTE300529800007';
select fixture.check_ok((select not (public.cargo_photo_waybills_v1(id) ? (fixture.photo(103)->>'path'))
    from public.cargo_load_items),'removed numbers do not survive in captions');
reset role;
create function fixture.tag(n int, new_track text, old_track text default null, actor int default 3, stage text default 'origin')
returns int language sql as $$
  select public.cargo_tag_photos_v1(i.id,fixture.id(actor),stage,i.updated_at,i.directory_customer_id,
    jsonb_build_array(jsonb_build_object('path',fixture.photo(n)->>'path','tracking',new_track,'before',old_track)))
  from public.cargo_load_items i;
$$;
-- A reviewed photo is evidence even when the original intake had no
-- tracking field. Cover older single/bulk clients that skip photo preflight.
savepoint reviewed;
set local role service_role;
insert into public.cargo_packed_cartons(request_id,code,load_id,item_id,directory_customer_id,gc_code,
    sealed_by,member_ids,tracking_numbers,item_ids)
  select fixture.id(900),'GC-340-ABCDEF123456-C001',load_id,item_id,directory_customer_id,gc_code,
    fixture.id(3),array[id],array[tracking_number],array[item_id] from public.cargo_parcels
    where tracking_number='JTE300529800002';
select fixture.denied($q$insert into public.cargo_parcels(tracking_number)
  values('GC-340-ABCDEF123456-C001')$q$,'23505','sealed carton keeps its existing duplicate response');
select fixture.denied($q$select fixture.tag(101,'GC340')$q$,'cargo_tracking_invalid','customer is not a waybill');
select fixture.denied($q$select fixture.tag(101,'JTE300529800004JTE300529800006')$q$,
  'cargo_tracking_invalid','a pasted pair cannot become a reviewed number');
select fixture.denied($q$select fixture.intake(700,array['JTE300529800008','5007954778217450079349810121'],2)$q$,
  'cargo_tracking_invalid','older clients cannot combine two numeric waybills');
select fixture.check_ok(fixture.tag(101,'JTE300529800006')=1 and fixture.tag(103,'JTE300529800006')=1,
  'two views of one historical piece on the same line');
select fixture.check_ok(public.cargo_photo_conflict_v1(fixture.id(72),'["JTE300529800009","JTE300529800006"]')
  = '{"index":1,"duplicate":false}'::jsonb and
  public.cargo_photo_conflict_v1(fixture.id(71),'["JTE300529800006"]')
  = '{"index":0,"duplicate":true}'::jsonb, 'stop before uploading against another owner or duplicating an old photo');
select fixture.denied($q$select public.cargo_receive_reviewed_v1(
    fixture.id(91),fixture.id(72),'GC-342','B','SHEIN',0,1,null,null,'2026-12-29','[]',3,fixture.id(3),
    'JTE300529800006','J&T','barcode','{"reason":"match","selected":"GC-342"}',null,false,fixture.id(564))$q$,
  'cargo_photo_other','a continuous scan cannot take the other customer’s photo number');
select fixture.denied($q$select fixture.intake(700,array['JTE300529800006','JTE300529800006'],1)$q$,
  'cargo_parcel_duplicate','one previously reviewed piece is not received twice');
select fixture.denied($q$select fixture.intake(800,array['JTE300529800008','JTE300529800006'],2)$q$,
  'cargo_parcel_duplicate','a conflict on the last label cancels the full receipt');
select fixture.denied($q$update public.cargo_parcels set tracking_number='JTE300529800006'
  where tracking_number='JTE300529800002'$q$,'cargo_tracking_taken','an edit cannot hide a reviewed number');
select fixture.check_ok((select count(*)=1 and sum(pieces)=3 and sum(dubai_weight_kg)=2 from public.cargo_load_items)
  and (select count(*)=2 from public.cargo_parcels)
  and public.cargo_waybill_owner_v1(fixture.id(8),'JTE300529800006') @> '{"gc_code":"GC-340","booked":false}'::jsonb
  and public.cargo_waybill_owner_v1(fixture.id(8),'JTE300529800008') is null,
  'Erbil still knows the original owner and no quantity, weight or first label leaked');
select fixture.check_ok(fixture.tag(101,null,'JTE300529800006')=1 and fixture.tag(103,null,'JTE300529800006')=1,
  'reviewers can still clear incorrect captions');
select fixture.check_ok(fixture.intake(700,array['JTE300529800006','JTE300529800006'],1) is not null,
  'intake works after the final incorrect reference is cleared');
rollback to reviewed;
release reviewed;
select public.gc_dispatch_with_reason_v1(fixture.id(91),fixture.id(1),1,'Historical fixture for captions');
set local role service_role;
select fixture.denied($q$select fixture.tag(101,'JTE300529800004',null,5)$q$,'cargo_invalid_staff','another warehouse');
select fixture.denied($q$select fixture.tag(101,'JTE300529800004',null,8,'erbil')$q$,'cargo_photo_invalid','wrong gallery');
select fixture.denied($q$select fixture.tag(999,'JTE300529800004')$q$,'cargo_photo_invalid','file not on this line');
select fixture.denied($q$select fixture.tag(101,'JTE300529800003')$q$,'cargo_photo_other','registered to another customer');
select fixture.denied($q$select fixture.tag(102,'JTE300529800004','JTE300529800002')$q$,'cargo_photo_changed','cannot relabel booked parcels');
select fixture.check_ok(fixture.tag(101,'JTE300529800004')=1,'old unassigned photo');
select fixture.denied($q$select fixture.tag(101,'JTE300529800006')$q$,'cargo_photo_changed','stale editor');
select fixture.check_ok(fixture.tag(101,'JTE300529800006','JTE300529800004')=1,'correct caption');
select fixture.check_ok((select public.cargo_photo_waybills_v1(id)->(fixture.photo(101)->>'path') =
    '{"tracking":"JTE300529800006","booked":false}'::jsonb from public.cargo_load_items),'reference stays separate from registered parcels');
select fixture.check_ok(public.cargo_waybill_owner_v1(fixture.id(8),'JTE300529800004') is null
    and public.cargo_waybill_owner_v1(fixture.id(8),'JTE300529800006') @> '{"gc_code":"GC-340","booked":false}'::jsonb
    and public.cargo_waybill_owner_v1(fixture.id(8),'JTE300529800003') is null,'only a reviewed origin caption identifies its owner, never a prealert');
select fixture.check_ok(fixture.tag(101,null,'JTE300529800006')=1,'clear caption');
select fixture.check_ok(public.cargo_waybill_owner_v1(fixture.id(8),'JTE300529800006') is null,'clearing a reference removes it from Erbil search');
select fixture.check_ok((select count(*)=2 from public.cargo_parcels) and
   (select boxes=0 and pieces=3 and dubai_weight_kg=2 and jsonb_array_length(dubai_photos)=23 from public.cargo_load_items),
   'historical tagging cannot change parcel count or weight');
select fixture.denied($q$select * from public.cargo_erbil_photo_links_v1((select id from public.cargo_load_items),
    3,null,'[{"path":"erbil/p1.jpg"}]',fixture.id(8),'["JTE300529800003"]')$q$,'cargo_photo_other','Erbil prealert conflict');
select fixture.check_ok((select status='shipped' from public.cargo_loads),'failed tags roll back arrival');
select id from public.cargo_erbil_photo_links_v1((select id from public.cargo_load_items),3,null,
  '[{"path":"erbil/p1.jpg"},{"path":"erbil/p2.jpg"}]',fixture.id(8),'["JTE300529800002",null]');
select fixture.check_ok((select weight_kg=3 and public.cargo_photo_waybills_v1(id)->'erbil/p1.jpg'->>'tracking'='JTE300529800002'
  and not public.cargo_photo_waybills_v1(id) ? 'erbil/p2.jpg' from public.cargo_load_items),'only the matched Erbil photo linked');
reset role;
rollback;
