-- The statements that cargo-loads sends for labels and corrected deliveries, against the real tables and
-- triggers in a private, disposable, local database (PostgreSQL 17). Everything is rolled back.
\ir support/loads-fixture.sql
\ir ../supabase/migrations/20261225211728_erbil_load_registration.sql
insert into public.customer_directory(id,gc_code,name) values(fixture.id(71),'GC-340','Example One');
insert into public.cargo_loads(id,load_code,status,origin,mode,billing_unit,shipped_at,arrived_at) values
 (fixture.id(51),'51','arrived','dubai','land','kg','2026-12-18 09:00+00','2026-12-24 09:00+00'),
 (fixture.id(52),'52','receiving','dubai','land','kg',null,null),
 (fixture.id(53),'53','arrived','dubai','land','kg','2026-12-18 09:00+00','2026-12-24 09:00+00'),
 (fixture.id(54),'54','arrived','dubai','land','kg','2026-12-18 09:00+00','2026-12-24 09:00+00');
insert into public.cargo_load_items(id,load_id,customer_label,item_type,boxes,pieces) select fixture.id(n+10),fixture.id(n),'Example','SHEIN',1,24 from generate_series(51,54) n;
create function fixture.code(load_no int,n int,sticker boolean) returns text language sql immutable as $$
  select case when sticker then 'GCN-0A1B2C'||load_no||'-C'||lpad(n::text,3,'0') else 'JTE'||load_no||lpad(n::text,6,'0') end $$;
insert into public.cargo_parcels(tracking_number,carrier,kind,carton_no,carton_total,load_id,item_id,received_on,read_method,created_at)
 select fixture.code(l,n,s),case when s then 'GLOBALL CLOUD' else 'J&T' end,case when s then 'sticker' else 'carrier' end,
   case when s then n end,case when s then 25 end,fixture.id(l),fixture.id(l+10),'2026-12-10','barcode','2026-12-10 09:00+00'
 from generate_series(51,54) l,generate_series(1,25) n,(values(false),(true)) k(s);
-- What remove_stickers sends: the conditions are repeated in the statement.
create function fixture.remove(load_no int) returns bigint language sql as $$
  with gone as (delete from public.cargo_parcels where item_id=fixture.id(load_no+10) and kind='sticker' and packed_carton_id is null
    and erbil_scanned_at is null and delivered_at is null returning 1) select count(*) from gone $$;
create function fixture.counted(load_no int) returns text language sql as $$
  select expected||'/'||registered from public.gc_erbil_receipt_lines where id=fixture.id(load_no+10) $$;
grant execute on all functions in schema fixture to service_role;
set local role service_role;

select fixture.check_ok(fixture.counted(51)='50/50','25 parcels with 25 name tags count as 50 cartons');
update public.cargo_parcels set erbil_scanned_at='2026-12-24 10:00+00' where tracking_number=fixture.code(51,7,true);
select fixture.check_ok(fixture.remove(51)=24,'every sticker goes, except the one scanned in Erbil');
select fixture.check_ok(fixture.counted(51)='26/26','the count is right again');
update public.cargo_parcels set erbil_scanned_at=null where tracking_number=fixture.code(51,7,true);
select fixture.check_ok(fixture.remove(51)=1,'the last one goes when its scan was taken back');
select fixture.check_ok(fixture.counted(51)='25/25','25 parcels');

-- While the load is receiving, a sticker that was already checked at the lorry loses its check.
reset role;
insert into public.gc_loading_checks(load_id,pass,unit_id,tracking,item_id,actor)
 select p.load_id,l.loading_pass,p.id,p.tracking_number,p.item_id,fixture.id(3) from public.cargo_parcels p join public.cargo_loads l on l.id=p.load_id
 where p.load_id in (fixture.id(52),fixture.id(53),fixture.id(54));
insert into public.gc_loading_departures(load_id,pass,actor,dispatched_at,units,reason,expected,held,problems)
 select id,loading_pass,fixture.id(1),'2026-12-18 09:00+00',40,'Lorry had to leave',50,0,1 from public.cargo_loads where id=fixture.id(54);
set local role service_role;
select fixture.check_ok(fixture.remove(52)=25,'stickers of a load that is still receiving');
select fixture.check_ok(count(*) filter(where voided_at is null)=25 and count(*) filter(where reason='changed')=25,'only the checks of the parcels stay')
 from public.gc_loading_checks where load_id=fixture.id(52);
-- A load that left after a full check keeps its numbers; one that left with a written reason can be corrected.
select fixture.denied('select fixture.remove(53)','gc_loading_changed','a checked departure keeps its numbers');
select fixture.check_ok(fixture.counted(53)='50/50','nothing was removed');
select fixture.check_ok(fixture.remove(54)=25,'a departure with a reason can be corrected');

-- A delivery that is taken back: the loose cartons first, then the line.
update public.cargo_parcels set erbil_scanned_at='2026-12-24 10:00+00' where item_id=fixture.id(61);
update public.cargo_load_items set erbil_arrived_at='2026-12-24 10:00+00' where id=fixture.id(61);
select fixture.check_ok(count(*)=25,'25 parcels in the Erbil store') from public.gc_in_depot where load_id=fixture.id(51) and depot='hawler';
update public.cargo_load_items set delivered_at='2026-12-24 12:00+00',delivered_by=fixture.id(1) where id=fixture.id(61);
update public.cargo_parcels set delivered_at='2026-12-24 12:00+00',delivered_by=fixture.id(1) where item_id=fixture.id(61) and packed_carton_id is null and delivered_at is null;
select fixture.check_ok(count(*)=0,'a delivery written by hand empties the store') from public.gc_in_depot where load_id=fixture.id(51);
update public.cargo_parcels set delivered_at=null,delivered_by=null where item_id=fixture.id(61) and packed_carton_id is null and delivered_at is not null;
update public.cargo_load_items set delivered_at=null,delivered_by=null where id=fixture.id(61);
select fixture.check_ok(count(*)=25,'taken back: all 25 are in the store again') from public.gc_in_depot where load_id=fixture.id(51) and depot='hawler';
rollback;
