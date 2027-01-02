-- Courier labels scanned in Erbil: one save registers and receives each parcel. Synthetic data in a private, disposable,
-- local database (PostgreSQL 17). Everything is rolled back.
\ir support/loads-fixture.sql
\ir ../supabase/migrations/20261218135203_warehouse_scan_review.sql
\ir ../supabase/migrations/20261225211728_erbil_load_registration.sql
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261229180703_cargo_photo_batches.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261230180953_cargo_photo_waybills.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261231083547_cargo_waybill_claims.sql`
:m
\ir ../supabase/migrations/20270102000500_erbil_parcel_labels.sql
insert into public.customer_directory(id,gc_code,name,is_active) values(fixture.id(71),'GC-340','Example One',true),
  (fixture.id(72),'GC-370','Example Two',true),(fixture.id(73),'GC-390','Switched off',false);
insert into public.cargo_prealerts(tracking_number,directory_customer_id) values('JT000000000101',fixture.id(71)),
  ('JT000000000102',fixture.id(72)),('JT000000000103',fixture.id(73));
-- labels: 'JT000000000101,JT000000000102'; stickers: cartons without a label.
-- request: one number for each form that staff fill in; sending the same form again keeps it.
create function fixture.scan(load_no int,labels text,line jsonb default '{}',stickers int default 0,batch text default 'A1B2C3D4',actor int default 1,add_to uuid default null,request int default 801)
returns jsonb language sql as $$
  select public.cargo_erbil_register_line_v2(fixture.id(load_no),fixture.id(actor),jsonb_build_object('directory_customer_id',fixture.id(71),
      'gc_code','GC-340','customer_label','Example One','item_type','SHEIN','boxes',0,'pieces',cardinality(string_to_array(labels,',')))||line,
    array(select 'GC-340-'||batch||'-C'||lpad(g::text,3,'0') from generate_series(1,stickers) g),add_to,
    (select jsonb_agg(jsonb_build_object('code',c,'carrier','J&T','method','barcode')) from unnest(string_to_array(labels,',')) c),fixture.id(request)) $$;
create function fixture.line(load_no int,kind text default 'SHEIN') returns public.cargo_load_items language sql as $$
  select * from public.cargo_load_items where load_id=fixture.id(load_no) and item_type=kind $$;
create function fixture.parcels(load_no int) returns bigint language sql as $$ select count(*) from public.cargo_parcels where load_id=fixture.id(load_no) $$;

-- Who may call it.
set local role anon;
select fixture.denied('select fixture.scan(61,''JT000000000101'')','42501','no registration without an account');
set local role authenticated;
select fixture.denied('select fixture.scan(61,''JT000000000101'')','42501','no registration past the server function');
select fixture.denied('select public.cargo_erbil_labels_v1(fixture.id(1),''{JT000000000101}'')','42501','no lookup past the server function');
set local role service_role;
insert into public.cargo_loads(id,load_code,status,origin,mode,billing_unit,arrived_at,registered_in_erbil)
 values(fixture.id(61),'E61','arrived','dubai','land','kg','2026-12-24 09:00+00',true),(fixture.id(62),'D62','receiving','dubai','land','kg',null,false),
  (fixture.id(63),'E63','arrived','dubai','land','kg','2026-12-24 09:00+00',true);
select fixture.denied('select fixture.scan(61,''JT000000000101'',actor=>'||n||')','gc_forbidden','role '||n||' cannot register goods'),
  fixture.denied('select public.cargo_erbil_labels_v1(fixture.id('||n||'),''{JT000000000101}'')','gc_forbidden','role '||n||' cannot look up labels')
 from generate_series(3,8) n;

-- A parcel of Dubai, one of them read from a photo only.
insert into public.cargo_load_items(id,load_id,directory_customer_id,gc_code,customer_label,item_type,boxes,pieces)
 values(fixture.id(620),fixture.id(62),fixture.id(72),'GC-370','Example Two','SHEIN',0,2);
insert into public.cargo_parcels(tracking_number,kind,load_id,item_id,directory_customer_id,gc_code,received_on,read_method)
 values('JT000000000201','carrier',fixture.id(62),fixture.id(620),fixture.id(72),'GC-370','2026-12-20','barcode');
insert into gc_receiving.photo_waybills(item_id,path,reference) values(fixture.id(620),'a.jpg','JT000000000202'),(fixture.id(620),'b.jpg','JT000000000202');
select fixture.check_ok(r->'taken'=jsonb_build_array(
    jsonb_build_object('code','JT000000000201','load_id',fixture.id(62),'load_code','D62','gc_code','GC-370','customer_label','Example Two','item_type','SHEIN','received',false),
    jsonb_build_object('code','JT000000000202','load_id',fixture.id(62),'load_code','D62','gc_code','GC-370','customer_label','Example Two','item_type','SHEIN','received',false))
  and r->'owners'='[{"code":"JT000000000101","gc_code":"GC-340"},{"code":"JT000000000102","gc_code":"GC-370"}]',
  'known parcels and announced parcels are named, a switched-off customer is not')
 from public.cargo_erbil_labels_v1(fixture.id(1),'{JT000000000101,JT000000000102,JT000000000103,JT000000000199,JT000000000201,JT000000000202}') r;
select fixture.denied('select public.cargo_erbil_labels_v1(fixture.id(1),''{}'')','cargo_register_invalid','a lookup needs a number');

-- One save: the line, its parcels, the arrival, the weight and the amount.
select fixture.check_ok(fixture.scan(61,'JT000000000101,JT000000000111,JT000000000112','{"weight_kg":4.2,"rate_usd_per_kg":1.5,"dubai_received_dates":["2026-12-21"]}')
 #>>'{item,amount_usd}'='6.30','a line with its amount');
select fixture.check_ok((l.boxes,l.pieces,l.weight_kg,l.registered_in_erbil)=(0,3,4.2,true) and l.erbil_arrived_at='2026-12-24 09:00+00','the line counts the scanned parcels')
 from fixture.line(61) l;
select fixture.check_ok(count(*)=3 and bool_and(kind='carrier' and carton_no is null and carton_total is null and carrier='J&T' and read_method='barcode'
  and received_on='2026-12-21' and erbil_scanned_at='2026-12-24 09:00+00' and erbil_scanned_by=fixture.id(1) and created_by=fixture.id(1)
  and directory_customer_id=fixture.id(71) and gc_code='GC-340'),'every parcel keeps its own number and is received in Erbil')
 from public.cargo_parcels where item_id=(fixture.line(61)).id;
select fixture.check_ok((expected,scanned,registered)=(3,3,3),'nothing of the line is missing') from public.gc_erbil_receipt_lines where load_id=fixture.id(61);
select fixture.check_ok(ready and expected=3 and scanned=3,'ready to hand over') from public.gc_erbil_batches_v1 where load_id=fixture.id(61);
select fixture.check_ok((select status from public.cargo_prealerts where tracking_number='JT000000000101')='received'
  and (select status from public.cargo_prealerts where tracking_number='JT000000000102')='waiting','the customer sees that the announced parcel arrived');

-- The answer was lost and staff press save again.
select fixture.check_ok(r->>'repeated'='true' and r#>>'{item,id}'=(fixture.line(61)).id::text and fixture.parcels(61)=3 and (fixture.line(61)).pieces=3,
  'the same form again changes nothing') from (select fixture.scan(61,'JT000000000112,JT000000000101,JT000000000111','{"weight_kg":4.2}') as r) t;
-- In any other form these labels are never a second parcel.
select fixture.check_ok(not r ? 'item' and r->'taken'->0->>'code'='JT000000000101' and r->'taken'->0->>'load_code'='E61' and r->'taken'->0->>'received'='true',
  label) from (values(fixture.scan(61,'JT000000000101,JT000000000111,JT000000000112','{"weight_kg":9}',request=>802),'another weight, typed after the lost answer'),
   (fixture.scan(61,'JT000000000101','{"directory_customer_id":null,"gc_code":null,"customer_label":"Walk-in","weight_kg":1}',request=>802),'another customer'),
   (fixture.scan(61,'JT000000000101','{"item_type":"IHERB","weight_kg":1}',request=>802),'another type'),(fixture.scan(63,'JT000000000101','{"weight_kg":1}'),'another load'),
   (fixture.scan(61,'JT000000000101','{"weight_kg":1}',actor=>2),'another person'),
   (fixture.scan(61,'JT000000000101,JT000000000113','{"weight_kg":1}',add_to=>(fixture.line(61)).id),'a new label beside one of them')) t(r,label);
select fixture.check_ok(r->'taken'->0->>'load_code'='D62' and fixture.parcels(63)=0,'a parcel that Dubai has on a photo is refused')
 from (select fixture.scan(63,'JT000000000202','{"weight_kg":1}') as r) t;
select fixture.check_ok(fixture.parcels(61)=3 and (fixture.line(61)).pieces=3,'nothing was added');

-- More parcels of the same customer are added on purpose.
select fixture.check_ok(fixture.scan(61,'JT000000000113','{"weight_kg":1}')->>'measured'='true' and fixture.parcels(61)=3,'staff are asked first');
select fixture.check_ok((r#>>'{item,pieces}')::int=4 and (r#>>'{item,weight_kg}')::numeric=5.2 and fixture.parcels(61)=4,'then the parcel and its weight are added')
 from (select fixture.scan(61,'JT000000000113','{"weight_kg":1}',add_to=>(fixture.line(61)).id) as r) t;

-- Cartons without a label stand beside the labelled parcels: they get a sticker each, the parcels none.
select fixture.check_ok(fixture.scan(63,'JT000000000121,JT000000000122,JT000000000124','{"boxes":2,"weight_kg":30}',2,'C1B2C3D4') ? 'item','three labelled parcels and two cartons');
select fixture.check_ok(count(*) filter (where kind='carrier')=3 and count(*) filter (where kind='sticker' and carton_total=2 and carton_no in (1,2) and receive_session is null)=2,
  'three labels and two stickers') from public.cargo_parcels where load_id=fixture.id(63);
select fixture.check_ok((expected,scanned,registered)=(5,5,5),'five in all, no more') from public.gc_erbil_receipt_lines where load_id=fixture.id(63);
select fixture.check_ok(r->>'repeated'='true' and fixture.parcels(63)=5,'sent again, still five') from (select fixture.scan(63,'JT000000000121,JT000000000122,JT000000000124','{"boxes":2,"weight_kg":30}',2,'C1B2C3D4') as r) t;
-- Twelve pieces in two labelled bags are two parcels.
select fixture.check_ok((fixture.scan(63,'JT000000000125,JT000000000126','{"item_type":"TOYS","pieces":12,"weight_kg":3}',request=>803)#>>'{item,pieces}')::int=12,'more pieces than labels');
select fixture.check_ok((expected,scanned,registered)=(2,2,2),'two parcels to find') from public.gc_erbil_receipt_lines where load_id=fixture.id(63) and item_type='TOYS';
select fixture.check_ok(fixture.scan(63,'JT000000000123','{"item_type":"IHERB","weight_kg":null}',request=>804)#>>'{item,erbil_arrived_at}' is null,'without a weight the line waits for the scales');
select fixture.check_ok((expected,scanned)=(1,1),'and its parcel is here') from public.gc_erbil_receipt_lines where load_id=fixture.id(63) and item_type='IHERB';

-- What can never be right.
select fixture.denied('select fixture.scan(63,''JT000000000131,JT000000000132'',''{"item_type":"C.O.S","pieces":1}'')','cargo_register_invalid','more labels than pieces');
select fixture.denied('select fixture.scan(63,''JT000000000131'',''{"item_type":"C.O.S","boxes":1,"pieces":0}'',1)','cargo_register_invalid','a labelled parcel is a piece');
select fixture.denied('select fixture.scan(63,''JT000000000131'',''{"item_type":"C.O.S"}'',1)','cargo_register_invalid','no sticker beside the label of a parcel');
select fixture.denied('select fixture.scan(63,''JT000000000131'',''{"item_type":"C.O.S","boxes":2}'')','cargo_register_invalid','a carton without a label needs a sticker');
select fixture.denied('select fixture.scan(63,''JT000000000131'',''{"item_type":"C.O.S"}'',request=>null)','cargo_register_invalid','a save without its number could be made twice');
select fixture.denied('select fixture.scan(63,''GC-340-A1B2C3D4-C009'',''{"item_type":"C.O.S"}'')','cargo_tracking_invalid','our own sticker is not a courier label');
select fixture.denied('select fixture.scan(63,''GC-340'',''{"item_type":"C.O.S"}'')','cargo_tracking_invalid','a customer code is not a parcel');
select fixture.denied('select fixture.scan(63,''JT000000000131,JT000000000131'',''{"item_type":"C.O.S"}'')','23505','one label twice');
select fixture.denied('select fixture.scan(62,''JT000000000131'',''{"item_type":"C.O.S"}'')','cargo_load_not_arrived','a load still open in Dubai');
select fixture.check_ok((fixture.line(63,'C.O.S')).id is null and fixture.parcels(62)=1,'nothing is left of a refused save');
select fixture.check_ok(coalesce(current_setting('gc.erbil_register',true),'')='','the permission ends with the save');
rollback;
