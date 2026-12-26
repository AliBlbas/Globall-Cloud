-- Synthetic loads in a private, disposable, local database (PostgreSQL 17). Everything is rolled back.
\ir support/loads-fixture.sql
\ir ../supabase/migrations/20261225211728_erbil_load_registration.sql
insert into public.customer_directory(id,gc_code,name) values(fixture.id(71),'GC-340','Example One'),(fixture.id(72),'GC-370','Example Two');
create function fixture.codes(batch text,n int,head text default 'GC-340') returns text[] language sql immutable as $$
  select array_agg(head||'-'||batch||'-C'||lpad(g::text,3,'0') order by g) from generate_series(1,n) g $$;
create function fixture.register(load_no int,batch text,line jsonb default '{}',cartons int default 1,actor int default 1,add_to uuid default null)
returns jsonb language sql as $$
  select public.cargo_erbil_register_line_v1(fixture.id(load_no),fixture.id(actor),jsonb_build_object('directory_customer_id',fixture.id(71),
    'gc_code','GC-340','customer_label','Example One','item_type','SHEIN','boxes',cartons,'pieces',0)||line,
    fixture.codes(batch,greatest(coalesce((line->>'boxes')::int,cartons),1)),add_to) $$;
create function fixture.line(load_no int,kind text default 'SHEIN') returns public.cargo_load_items language sql as $$
  select * from public.cargo_load_items where load_id=fixture.id(load_no) and item_type=kind $$;
create function fixture.cartons(load_no int) returns bigint language sql as $$
  select count(*) from public.cargo_parcels where load_id=fixture.id(load_no) $$;

-- Who may call it.
set local role anon;
select fixture.denied('select fixture.register(51,''A1B2C3D4'')','42501','no registration without an account');
set local role authenticated;
select fixture.denied('select fixture.register(51,''A1B2C3D4'')','42501','no registration past the server function');
select fixture.denied('select public.cargo_erbil_delete_load_v1(fixture.id(51),fixture.id(1))','42501','no deletion past the server function');
set local role service_role;
insert into public.cargo_loads(id,load_code,status,origin,mode,billing_unit,arrived_at,registered_in_erbil,goods_dates,declared_cartons,declared_weight_kg)
 values(fixture.id(51),'E51','arrived','dubai','land','kg','2026-12-24 09:00+00',true,'{2026-12-20,2026-12-21}',40,1250.5),
  (fixture.id(52),'D52','receiving','dubai','land','kg',null,false,'{}',null,null),
  (fixture.id(53),'D53','closed','dubai','land','kg','2026-12-01 09:00+00',false,'{}',null,null),
  (fixture.id(55),'S55','arrived','china','sea','cbm','2026-12-23 09:00+00',true,'{}',null,null),
  (fixture.id(56),'E56','arrived','usa','air','kg','2026-12-23 09:00+00',true,'{}',null,null),
  (fixture.id(57),'E57','arrived','dubai','air','kg','2026-12-23 22:30+00',true,'{}',null,null);
select fixture.denied('select fixture.register(51,''A1B2C3D4'',actor=>'||n||')','gc_forbidden',role||' cannot register goods')
 from (values(3,'Dubai warehouse'),(4,'accountant'),(5,'China warehouse'),(6,'driver'),(7,'operations'),(8,'Erbil warehouse'),(99,'an unknown person')) t(n,role);
select fixture.denied('select public.cargo_erbil_delete_load_v1(fixture.id(56),fixture.id('||n||'))','gc_forbidden','role '||n||' cannot delete a load')
 from generate_series(3,8) n;
reset role;
update public.staff set is_active=false where id=fixture.id(2);
set local role service_role;
select fixture.denied('select fixture.register(51,''A1B2C3D4'',actor=>2)','gc_forbidden','a switched-off admin cannot register goods');
reset role;
update public.staff set is_active=true where id=fixture.id(2);
set local role service_role;

-- One save: the line, its cartons, the arrival, the weight and the amount.
select fixture.check_ok(fixture.register(51,'A1B2C3D4','{"weight_kg":24.5,"rate_usd_per_kg":1.5,"dubai_received_dates":["2026-12-21","2026-12-20"],"erbil_photos":[{"path":"a.jpg"}]}',3)
 #>>'{item,amount_usd}'='36.75','a line with its amount');
select fixture.check_ok((l.registered_in_erbil,l.billing_unit,l.boxes,l.pieces,l.weight_kg,l.rate_usd_per_kg,l.gc_code,l.customer_label)
  =(true,'kg',3,0,24.5,1.5,'GC-340','Example One') and l.erbil_arrived_at='2026-12-24 09:00+00' and l.created_by=fixture.id(1) and l.updated_by=fixture.id(1)
  and l.dubai_received_dates='{2026-12-20,2026-12-21}' and jsonb_array_length(l.erbil_photos)=1,'everything typed is on the line, days in order') from fixture.line(51) l;
select fixture.check_ok(count(*)=3 and min(carton_no)=1 and max(carton_no)=3 and bool_and(carton_total=3 and kind='sticker' and carrier='GLOBALL CLOUD'
  and read_method='manual' and received_on='2026-12-21' and erbil_scanned_at='2026-12-24 09:00+00' and erbil_scanned_by=fixture.id(1)
  and created_by=fixture.id(1) and directory_customer_id=fixture.id(71) and gc_code='GC-340'),'three stickers, all received in Erbil')
 from public.cargo_parcels where item_id=(fixture.line(51)).id;
select fixture.check_ok((expected,scanned,registered)=(3,3,3),'nothing of the line is missing') from public.gc_erbil_receipt_lines where load_id=fixture.id(51);
select fixture.check_ok(not exists(select 1 from public.gc_warehouse_flags where load_id=fixture.id(51)),'no warehouse warning');
select fixture.check_ok(ready and expected=3 and scanned=3,'ready to hand over') from public.gc_erbil_batches_v1 where load_id=fixture.id(51);
select fixture.check_ok(count(*)=3 and bool_and(depot='hawler' and received='2026-12-24'),'in the Erbil stock since the arrival day') from public.gc_in_depot where load_id=fixture.id(51);

-- The answer was lost and staff press save again.
select fixture.check_ok(r->>'repeated'='true' and r#>>'{item,id}'=(fixture.line(51)).id::text and fixture.cartons(51)=3 and (fixture.line(51)).boxes=3,
 'a repeated save changes nothing') from (select fixture.register(51,'A1B2C3D4','{"weight_kg":24.5}',3) as r) t;

-- The same customer and type again: staff are asked first.
select fixture.check_ok(not r ? 'item' and r#>>'{exists,id}'=(fixture.line(51)).id::text and r->>'measured'='true' and r->>'locked' is null and fixture.cartons(51)=3,
 'an existing line is shown, not changed') from (select fixture.register(51,'B1B2C3D4','{"weight_kg":4}',1,2) as r) t;
select fixture.denied('select fixture.register(51,''B1B2C3D4'',''{}'',1,2,(fixture.line(51)).id)','cargo_register_weight','an addition to weighed goods needs its weight');
select fixture.denied('select fixture.register(51,''B1B2C3D4'',''{"weight_kg":4,"item_type":"IHERB"}'',1,2,(fixture.line(51)).id)','cargo_register_changed','no addition to another type');
select fixture.denied('select fixture.register(51,''B1B2C3D4'',''{"weight_kg":4,"directory_customer_id":"'||fixture.id(72)||'"}'',1,2,(fixture.line(51)).id)','cargo_register_changed','no addition to another customer');
select fixture.denied('select fixture.register(57,''B1B2C3D4'',''{"weight_kg":4}'',1,2,(fixture.line(51)).id)','cargo_register_changed','no addition to a line of another load');
select fixture.check_ok(fixture.register(51,'B1B2C3D4','{"weight_kg":4,"rate_usd_per_kg":9,"dubai_received_dates":["2026-12-22"],"erbil_photos":[{"path":"b.jpg"}]}',1,2,(fixture.line(51)).id)
 #>>'{item,boxes}'='4','an addition staff asked for');
select fixture.check_ok((l.boxes,l.weight_kg,l.rate_usd_per_kg,l.amount_usd)=(4,28.5,1.5,42.75) and l.created_by=fixture.id(1) and l.updated_by=fixture.id(2)
  and l.dubai_received_dates='{2026-12-20,2026-12-21,2026-12-22}' and jsonb_array_length(l.erbil_photos)=2 and fixture.cartons(51)=4,
 'it keeps the price and sums the rest') from fixture.line(51) l;
select fixture.check_ok(r->>'repeated'='true' and (fixture.line(51)).boxes=4 and (fixture.line(51)).weight_kg=28.5,'a repeated addition changes nothing')
 from (select fixture.register(51,'B1B2C3D4','{"weight_kg":4}',1,2,(fixture.line(51)).id) as r) t;

-- Without a weight the cartons are there and the line waits to be weighed as a whole.
select fixture.check_ok(fixture.register(51,'C1B2C3D4','{"item_type":"IHERB"}',2) ? 'item','goods without a weight');
select fixture.check_ok(l.erbil_arrived_at is null and l.weight_kg is null and l.dubai_received_dates='{}','not weighed yet') from fixture.line(51,'IHERB') l;
select fixture.check_ok(count(*)=2 and bool_and(received_on='2026-12-24' and erbil_scanned_at is not null),'cartons received, day of the arrival') from public.cargo_parcels where item_id=(fixture.line(51,'IHERB')).id;
select fixture.check_ok(fixture.register(51,'D1B2C3D4','{"item_type":"IHERB"}',1)->>'measured'='false','staff are told the line has no weight');
select fixture.denied('select fixture.register(51,''D1B2C3D4'',''{"item_type":"IHERB","weight_kg":3}'',1,1,(fixture.line(51,''IHERB'')).id)','cargo_register_weight','a part of an unweighed line is not weighed alone');
select fixture.check_ok((fixture.register(51,'D1B2C3D4','{"item_type":"IHERB","rate_usd_per_kg":10}',1,1,(fixture.line(51,'IHERB')).id) #>>'{item,boxes}')='3','a third carton');
select fixture.check_ok(l.weight_kg is null and l.rate_usd_per_kg=10,'a missing price is filled in') from fixture.line(51,'IHERB') l;
select public.cargo_erbil_arrival_v2((fixture.line(51,'IHERB')).id,6,null,'[]',fixture.id(8));
select fixture.check_ok(l.amount_usd=60 and l.erbil_arrived_at is not null,'the Erbil warehouse weighs it as usual') from fixture.line(51,'IHERB') l;

-- A name without a GC code, loose pieces, and a day that is already the next one in Erbil.
select fixture.check_ok(fixture.register(57,'E1B2C3D4','{"directory_customer_id":null,"gc_code":null,"customer_label":" Walk-in ","pieces":7,"boxes":0,"weight_kg":2}')#>>'{item,customer_label}'='Walk-in','a customer without a code');
select fixture.check_ok(l.boxes=0 and l.pieces=7 and fixture.cartons(57)=1 and (select received_on='2026-12-24' from public.cargo_parcels where item_id=l.id),'loose pieces have one sticker, on the Erbil day') from fixture.line(57) l;
select fixture.check_ok(fixture.register(57,'E2B2C3D4','{"directory_customer_id":null,"gc_code":null,"customer_label":"walk-IN","weight_kg":2}') ? 'exists','the same name is the same customer');

-- Sea loads go by CBM.
select fixture.check_ok((fixture.register(55,'F1B2C3D4','{"cbm":1.25,"weight_kg":300,"rate_usd_per_kg":300}',5)#>>'{item,amount_usd}')::numeric=375,'CBM times the price');
select fixture.check_ok((fixture.line(55)).billing_unit='cbm' and (fixture.line(55)).weight_kg=300,'the weight is kept beside it');
select fixture.check_ok(fixture.register(55,'F2B2C3D4','{"weight_kg":80,"item_type":"TOYS"}',1) ? 'item' and (fixture.line(55,'TOYS')).erbil_arrived_at is null,'kilos alone do not finish a sea line');
select fixture.check_ok((fixture.register(55,'F3B2C3D4','{"cbm":0.5}',1,1,(fixture.line(55)).id)#>>'{item,cbm}')::numeric=1.75 and (fixture.line(55)).weight_kg=300,'an addition by CBM keeps the known kilos');

-- Wrong input and loads in another state.
select fixture.denied('select public.cargo_erbil_register_line_v1(fixture.id(51),fixture.id(1),''{"customer_label":"X","item_type":"C.O.S","boxes":2,"pieces":0}'',fixture.codes(''AAAAAAAA'',1),null)','cargo_register_invalid','a sticker for every carton');
select fixture.denied('select fixture.register(51,''AAAAAAAB'',''{"item_type":"C.O.S","boxes":0}'')','cargo_register_invalid','no line without goods');
select fixture.denied('select fixture.register(51,''AAAAAAAC'',''{"item_type":"C.O.S","weight_kg":0}'')','cargo_register_invalid','no zero weight');
select fixture.denied('select fixture.register(51,''AAAAAAAD'',''{"item_type":"C.O.S"}'',1000)','cargo_register_invalid','at most 999 cartons in one save');
select fixture.denied('select fixture.register(52,''AAAAAAAE'')','cargo_load_not_arrived','a load still open in Dubai');
select fixture.denied('select fixture.register(53,''AAAAAAAE'')','cargo_load_closed','a closed load');
select fixture.denied('select fixture.register(98,''AAAAAAAE'')','cargo_load_not_found','an unknown load');
select fixture.denied('select fixture.register(51,''A1B2C3D4'',''{"item_type":"C.O.S"}'',3,2)','23505','a sticker code is never used twice');
select fixture.check_ok((fixture.line(51,'C.O.S')).id is null,'nothing is left of a refused save');

-- Goods that left the shelf are not changed.
update public.cargo_load_items set delivered_at=now() where id=(fixture.line(57)).id;
select fixture.check_ok(fixture.register(57,'E3B2C3D4','{"directory_customer_id":null,"gc_code":null,"customer_label":"Walk-in","weight_kg":2}')->>'locked'='delivered','staff see that it is delivered');
select fixture.denied('select fixture.register(57,''E3B2C3D4'',''{"directory_customer_id":null,"gc_code":null,"customer_label":"Walk-in","weight_kg":2}'',1,1,(fixture.line(57)).id)','cargo_already_delivered','no addition to delivered goods');
reset role;
insert into public.gc_trips(id,driver,day,route,fingerprint,planner) values(fixture.id(801),fixture.id(6),current_date,'Test route','x',fixture.id(1));
insert into public.gc_trip_stops(id,trip_id,position,item_id,reference,status) select fixture.id(802),fixture.id(801),1,(fixture.line(51)).id,'E51','out';
set local role service_role;
select fixture.check_ok(fixture.register(51,'B2B2C3D4','{"weight_kg":4}')->>'locked'='out','staff see that it is with a driver');
select fixture.denied('select fixture.register(51,''B2B2C3D4'',''{"weight_kg":4}'',1,1,(fixture.line(51)).id)','cargo_goods_out','no addition to goods with a driver');

-- A departure from Dubai that was fully checked.
insert into public.cargo_loads(id,load_code,status) values(fixture.id(54),'D54','receiving');
insert into public.cargo_load_items(id,load_id,directory_customer_id,gc_code,customer_label,item_type,boxes) values(fixture.id(540),fixture.id(54),fixture.id(71),'GC-340','Example One','SHEIN',2);
insert into public.cargo_parcels(tracking_number,kind,carton_no,carton_total,load_id,item_id,directory_customer_id,gc_code)
 select 'GC-340-0D0D0D0D-C00'||n,'sticker',n,2,fixture.id(54),fixture.id(540),fixture.id(71),'GC-340' from generate_series(1,2) n;
select public.gc_check_loading_v1(fixture.id(54),fixture.id(3),1,'GC-340-0D0D0D0D-C00'||n,null) from generate_series(1,2) n;
update public.cargo_loads set status='shipped',updated_by=fixture.id(3) where id=fixture.id(54);
update public.cargo_loads set status='arrived',arrived_at='2026-12-24 09:00+00',updated_by=fixture.id(8) where id=fixture.id(54);
select public.cargo_erbil_arrival_v2(fixture.id(540),10,null,'[]',fixture.id(8));
select fixture.denied('insert into public.cargo_load_items(load_id,customer_label,item_type,boxes) values(fixture.id(54),''X'',''IHERB'',1)','gc_loading_changed','goods of the origin cannot be added after a checked departure');
select fixture.check_ok(fixture.register(54,'0E0E0E0E','{"item_type":"IHERB","weight_kg":3,"rate_usd_per_kg":10}',2) ? 'item','goods registered in Erbil can');
select fixture.check_ok((fixture.register(54,'0F0F0F0F','{"weight_kg":5}',1,1,fixture.id(540))#>>'{item,boxes}')='3','a forgotten carton is added to a line of Dubai');
select fixture.check_ok(coalesce(current_setting('gc.erbil_register',true),'')='','the permission ends with the save');
select fixture.denied('update public.cargo_load_items set boxes=9 where id=fixture.id(540)','gc_loading_changed','the line of Dubai stays protected');
select fixture.denied('delete from public.cargo_load_items where id=fixture.id(540)','gc_loading_changed','and cannot be deleted');
select fixture.denied('delete from public.cargo_parcels where tracking_number=''GC-340-0D0D0D0D-C001''','gc_loading_changed','nor its cartons');
select fixture.denied('update public.cargo_load_items set boxes=9,registered_in_erbil=true where id=fixture.id(540)','gc_loading_changed','nor marked as registered in Erbil');
update public.cargo_load_items set item_type='VITAMINS',boxes=2 where id=(fixture.line(54,'IHERB')).id;
insert into public.cargo_parcels(tracking_number,kind,carton_no,carton_total,load_id,item_id) select 'GCN-0A0A0A0A-C001','sticker',1,1,fixture.id(54),(fixture.line(54,'VITAMINS')).id;
select fixture.check_ok((fixture.line(54,'VITAMINS')).boxes=2,'a line of Erbil can be corrected');
delete from public.cargo_load_items where id=(fixture.line(54,'VITAMINS')).id;
select fixture.check_ok(fixture.cartons(54)=3,'and removed with its cartons');
select fixture.check_ok((select units=2 and reason is null from public.gc_loading_departures where load_id=fixture.id(54))
 and (select count(*)=2 from public.gc_loading_checks where load_id=fixture.id(54) and voided_at is null),'the checked departure is as it was');

-- A wrong arrival day is corrected on the load; its goods follow, goods weighed later keep their own day.
insert into public.cargo_loads(id,load_code,status,arrived_at,registered_in_erbil) values(fixture.id(58),'E58','arrived','2026-12-24 09:00+00',true);
select fixture.check_ok(fixture.register(58,'A5A5A5A5','{"weight_kg":2}',2) ? 'item' and fixture.register(58,'A6A6A6A6','{"item_type":"IHERB","dubai_received_dates":["2026-12-18"]}') ? 'item'
  and fixture.register(58,'A7A7A7A7','{"item_type":"TOYS"}') ? 'item','goods of the load');
select public.cargo_erbil_arrival_v2((fixture.line(58,'TOYS')).id,1,null,'[]',fixture.id(8));
update public.cargo_loads set arrived_at='2026-12-22 09:00+00' where id=fixture.id(58);
select fixture.check_ok((fixture.line(58)).erbil_arrived_at='2026-12-22 09:00+00' and (fixture.line(58,'IHERB')).erbil_arrived_at is null
  and (fixture.line(58,'TOYS')).erbil_arrived_at>'2026-12-24','the arrival of the goods follows the load');
select fixture.check_ok(count(*)=4 and bool_and(p.erbil_scanned_at='2026-12-22 09:00+00')
  and bool_and(p.received_on=case i.item_type when 'IHERB' then date '2026-12-18' else date '2026-12-22' end),'so do their cartons, a known goods day stays')
 from public.cargo_parcels p join public.cargo_load_items i on i.id=p.item_id where p.load_id=fixture.id(58);
update public.cargo_loads set arrived_at='2026-12-23 09:00+00' where id=fixture.id(54);
select fixture.check_ok((fixture.line(54)).erbil_arrived_at<>'2026-12-23 09:00+00','goods of the origin keep the day they were weighed');

-- An empty load registered by mistake.
select fixture.denied('select public.cargo_erbil_delete_load_v1(fixture.id(51),fixture.id(1))','cargo_load_not_empty','a load with goods stays');
select fixture.denied('select public.cargo_erbil_delete_load_v1(fixture.id(52),fixture.id(1))','gc_forbidden','a load of the origin stays');
select fixture.denied('select public.cargo_erbil_delete_load_v1(fixture.id(98),fixture.id(1))','cargo_load_not_found','an unknown load cannot be deleted');
reset role;
insert into public.gc_load_expenses(load_id) values(fixture.id(56));
grant select on public.gc_load_expenses to service_role;
set local role service_role;
select fixture.denied('select public.cargo_erbil_delete_load_v1(fixture.id(56),fixture.id(1))','cargo_load_not_empty','a load with costs stays');
reset role;
delete from public.gc_load_expenses;
set local role service_role;
select public.cargo_erbil_delete_load_v1(fixture.id(56),fixture.id(2));
select fixture.check_ok(not exists(select 1 from public.cargo_loads where id=fixture.id(56)),'an admin deletes an empty load');

-- Facts of the load.
select fixture.denied('update public.cargo_loads set '||change||' where id=fixture.id(51)','23514',label) from (values
 ('goods_dates=array[null]::date[]','no empty goods day'),
 ('goods_dates=(select array_agg(d::date) from generate_series(date ''2026-01-01'',date ''2026-03-05'',''1 day'') d)','at most 62 goods days'),
 ('declared_cartons=0','no zero cartons'),('declared_weight_kg=0','no zero kilos'),('declared_cbm=0','no zero CBM')) t(change,label);
reset role;
rollback;
