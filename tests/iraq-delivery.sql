\ir support/erbil-fixture.sql
\ir support/iraq-fixture.sql
\ir ../supabase/migrations/20261221185218_erbil_stock_totals.sql
\ir ../supabase/migrations/20261226113632_erbil_stock_in_carrier_custody.sql
set local role anon;
select fixture.denied('select * from public.gc_erbil_stock_lines','42501','no public stock detail');
select fixture.denied('select * from public.gc_iraq_members','42501','no public domestic delivery data');
set local role authenticated;
select fixture.denied('select * from public.gc_erbil_stock_lines','42501','no direct access to staff stock detail');
select fixture.denied('select * from public.gc_erbil_portal_v1','42501','no direct customer queries');
select fixture.denied('select fixture.ship_data(450,null)','42501','no public access to the booking list');
set local role service_role;
do $$ declare box public.cargo_packed_cartons;begin
  perform fixture.pack(61,1,7,301);
  select * into strict box from public.cargo_packed_cartons where item_id=fixture.id(61);
  perform public.gc_check_loading_v1(box.load_id,fixture.id(3),1,box.code,null);
  update public.cargo_loads set status='shipped',updated_by=fixture.id(3) where id=box.load_id;
  perform public.cargo_erbil_scan_v2(box.code,fixture.id(8),box.load_id,null,null);
  perform fixture.save(61,451,fixture.form(61,'forward'));
end $$;
select fixture.denied($q$select fixture.ship_event(901,451,null,'send',null,8,false)$q$,'gc_choice_changed','no dispatch on partial receipt');
update public.cargo_load_items set erbil_arrived_at=now() where id=fixture.id(61);
select fixture.denied($q$select fixture.ship_event(901,451,null,'send',null,3,false)$q$,'gc_forbidden','no dispatch from Dubai');
select fixture.denied($q$select fixture.ship_event(901,451,null,'send',null,6,false)$q$,'gc_forbidden','driver cannot book');
select fixture.denied($q$select fixture.ship_event(901,451,null,'send',repeat('0',64))$q$,'gc_choice_changed','manifest revision required');
select fixture.denied($q$select fixture.ship_event(901,451,null,'send')$q$,'gc_invalid','receipt must already be in private evidence');
select fixture.check_ok(fixture.ship_event(901,451,null,'send',null,8,false) @> '{"ready":true}' and
 (select count(*)=0 from public.gc_iraq_shipments),'preflight does not ship');
select fixture.ship_photo(901,451);
select fixture.check_ok((select stock_cartons=1 from public.gc_erbil_stock_totals where load_id=fixture.id(51))
  and (select scanned=1 from public.gc_erbil_stock_lines where id=fixture.id(61)),
  'requesting a local courier does not remove a carton from the warehouse');
do $$ declare v text:=fixture.ship_data(451); data jsonb;
begin
  data:=public.gc_erbil_choice_v2(null,null,fixture.id(8),fixture.id(61),null,null);
  perform fixture.check_ok(data#>>'{manifest,version}'=v and data#>>'{manifest,ready}'='true','staff reviewed the current request');
  perform fixture.check_ok(fixture.ship_event(901,451,null,'send',v) @> '{"replayed":false,"remaining":1}',
    'carrier received goods and no receipt is claimed');
  perform fixture.check_ok(fixture.ship_event(901,451,null,'send',v) @> '{"replayed":true}', 'lost acknowledgment reuses booking');
  perform fixture.denied(format('select fixture.ship_event(901,451,null,''send'',%L,8,true,null,null,''ALT-1'')',v),
    'gc_conflict','different intent cannot reuse the key');
  data:=public.gc_erbil_choice_v2(fixture.id(771),fixture.id(71),null,fixture.id(61),null,null);
  perform fixture.check_ok(data @> '{"assigned":true,"local_delivery":{"state":"carrier","carrier":"Example Courier","tracking":"SHIP-901"}}'
    and not (data ? 'manifest') and not (data->'local_delivery' ? 'id'),'portal sees tracking without internal proof IDs');
end $$;
select fixture.check_ok((select count(*)=7 and count(delivered_at)=0 from public.cargo_parcels where item_id=fixture.id(61))
  and (select stock_cartons=0 and cartons_in_erbil=1 from public.gc_erbil_stock_totals where load_id=fixture.id(51))
  and not exists(select from public.gc_erbil_stock_lines where id=fixture.id(61))
  and (select scanned=1 and delivered=0 from public.gc_erbil_receipt_lines where id=fixture.id(61))
  and (select count(*)=0 from public.gc_current_inventory where load_id=fixture.id(51))
  and fixture.trips()->'rows'='[]',
  'not delivered, not on the warehouse floor, not available to another driver');
select fixture.check_ok(public.gc_erbil_board_v2(fixture.id(8),'carrier','','ship-901',0,0) @> '{"total":1,"counts":{"unsent":0}}',
  'staff search by local carrier label');
select fixture.denied($q$select fixture.proof(61,451,'Some courier')$q$,'gc_choice_changed','direct handover blocked in transit');
select fixture.denied($q$select fixture.save(61,452,fixture.form(61,'hold'))$q$,'gc_conflict','changes blocked after departure');
select fixture.denied($q$select fixture.ship_event(902,451,901,'returned')$q$,'gc_invalid','return requires evidence');
select fixture.ship_photo(902,451,'returned');
select fixture.check_ok(fixture.ship_event(902,451,901,'returned') @> '{"remaining":0}','return saved');
select fixture.check_ok((select count(*)=1 from public.gc_current_inventory where load_id=fixture.id(51))
  and (select stock_cartons=1 and cartons_in_erbil=1 from public.gc_erbil_stock_totals where load_id=fixture.id(51))
  and (select scanned=1 from public.gc_erbil_stock_lines where id=fixture.id(61))
  and (select count(*)=0 from public.cargo_parcels where item_id=fixture.id(61) and delivered_at is not null)
  and public.gc_erbil_board_v2(fixture.id(8),'returned','','',0,0) @> '{"total":1,"counts":{"review":1,"unsent":0}}',
  'return restores a single physical carton and requests follow-up');
select fixture.denied($q$select fixture.ship_event(903,451,null,'send')$q$,'gc_conflict','new consent before resending');
select fixture.denied($q$select fixture.proof(61,451,'Some courier')$q$,'gc_choice_changed','a return invalidates the original handover');
select fixture.check_ok(not (fixture.see(61,8)->>'ready')::boolean,'returned order requires fresh instructions before assignment');
select fixture.save(61,452,fixture.form(61,'forward'));
select fixture.denied($q$select fixture.ship_event(903,452,null,'send',null,8,false,null,null,'SHIP-901')$q$,
 'gc_conflict','waybill cannot be attached to two dispatches by the same carrier');
select fixture.ship_photo(903,452);
select fixture.ship_event(903,452,null,'send');
select fixture.ship_photo(904,452);
do $$ declare code text;v text; wrong text;begin
 code:=public.gc_receipt_request_v1(fixture.id(771),fixture.id(71),fixture.id(61),true)->>'pin';
 wrong:=case when code='01234567' then '87654321' else '01234567' end;
 v:=fixture.ship_data(452,903);
 perform fixture.denied($q$select fixture.ship_event(904,452,903,'delivered')$q$,'gc_receipt_required','customer code cannot be skipped');
 perform fixture.check_ok(fixture.ship_event(904,452,903,'delivered',v,8,true,wrong,fixture.id(61)) @> '{"mismatch":true}',
   'wrong code refuses handover');
 perform fixture.check_ok((select attempts=1 from public.gc_receipt_codes where item_id=fixture.id(61))
   and (select count(*)=1 from public.gc_iraq_members where result_id is null)
   and (select delivered_at is null from public.cargo_load_items where id=fixture.id(61)), 'failed attempt counted without moving goods');
 perform fixture.check_ok(fixture.ship_event(904,452,903,'delivered',v,8,true,code,fixture.id(61)) @> '{"remaining":0,"replayed":false}',
   'customer proof resolves the active order');
 perform fixture.check_ok(fixture.ship_event(904,452,903,'delivered',v,8,true,code,fixture.id(61)) @> '{"replayed":true}',
   'repeated confirmation remains idempotent');
end $$;
select fixture.check_ok((select count(delivered_at)=7 from public.cargo_parcels where item_id=fixture.id(61))
 and (select stock_cartons=0 and cartons_in_erbil=1 from public.gc_erbil_stock_totals where load_id=fixture.id(51))
 and not exists(select from public.gc_erbil_stock_lines where id=fixture.id(61))
 and (select count(*)=0 from public.gc_current_inventory where load_id=fixture.id(51))
 and (select count(*)=0 from public.gc_iraq_members where result_id is null)
 and (select transit='delivered' from public.gc_erbil_portal_v1 where item_id=fixture.id(61)),
 'all seven parcels delivered once after return and renewed request');
select fixture.check_ok(public.gc_iraq_log_v1(fixture.id(8),'GC340',0)
  @> '{"total":2,"rows":[{"tracking":"SHIP-901","returned":1},{"tracking":"SHIP-903","delivered":1,"remaining":0}]}'
    and public.gc_iraq_log_v1(fixture.id(8),'ship-903',0)->>'total'='1','closed activity log and tracking lookup');
select fixture.check_ok(public.gc_iraq_proof_v1(fixture.id(8),fixture.id(902),fixture.id(451))->>'purpose'='returned',
  'only linked proof can be viewed');
select fixture.denied('select public.gc_iraq_proof_v1(fixture.id(8),fixture.id(902),fixture.id(452))','gc_forbidden','wrong request proof');
select fixture.denied('select public.gc_iraq_proof_v1(fixture.id(3),fixture.id(902),fixture.id(451))','gc_forbidden','other branch proof');
select fixture.denied('select public.gc_iraq_log_v1(fixture.id(6),'''',0)','gc_forbidden','driver cannot read carrier history');

-- One physical carton contains two product types. A different customer's
-- loose parcel arrives on the same load and stays at the Erbil office.
do $$ declare b public.cargo_packed_cartons;
begin
  perform fixture.pack(63,15,21,305);
  select * into strict b from public.cargo_packed_cartons where request_id=fixture.id(305);
  perform public.gc_check_loading_v1(b.load_id,fixture.id(3),1,b.code,null);
  perform public.gc_check_loading_v1(b.load_id,fixture.id(3),1,'JTE30000000022',null);
  update public.cargo_loads set status='shipped',shipped_at=now(),updated_by=fixture.id(3) where id=b.load_id;
  perform public.cargo_erbil_scan_v2(b.code,fixture.id(8),b.load_id,null,null);
  perform public.cargo_erbil_scan_v2('JTE30000000022',fixture.id(8),b.load_id,null,null);
  update public.cargo_load_items set erbil_arrived_at=now() where load_id=b.load_id;
  perform fixture.save(63,453,fixture.form(63,'forward'));
  perform fixture.check_ok((select stock_cartons=2 from public.gc_erbil_stock_totals where load_id=b.load_id)
    and (select count(*)=3 from public.gc_erbil_stock_lines where load_id=b.load_id),
    'two product types share one carton beside another customer parcel');
  perform fixture.ship_photo(905,453);
  perform fixture.ship_event(905,453,null,'send');
  perform fixture.check_ok((select stock_cartons=1 and cartons_in_erbil=2 from public.gc_erbil_stock_totals where load_id=b.load_id)
    and (select count(*)=1 and bool_and(id=fixture.id(65)) from public.gc_erbil_stock_lines where load_id=b.load_id),
    'courier takes both product types and leaves the other customer parcel in stock');
  perform fixture.ship_photo(906,453,'returned');
  perform fixture.ship_event(906,453,905,'returned');
  perform fixture.check_ok((select stock_cartons=2 from public.gc_erbil_stock_totals where load_id=b.load_id)
    and (select count(*)=3 from public.gc_erbil_stock_lines where load_id=b.load_id),
    'return adds one physical carton back for both product types');
end $$;
rollback;
