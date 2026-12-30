\ir support/erbil-fixture.sql
\ir support/iraq-fixture.sql
\ir ../supabase/migrations/20261230003322_erbil_carrier_remittances.sql
grant select,insert on public.staff_activity_log to service_role;
update public.staff set role='finance' where id=fixture.id(5);

create function fixture.money(n int,ship int,rev int,state text,kind text,amount bigint,ref text,actor int default 4,
  undoes int default null) returns jsonb language sql as $$
 select public.gc_carrier_cash_event_v1(fixture.id(actor),fixture.id(n),fixture.id(ship),rev,state,kind,amount,ref,fixture.id(undoes))
$$;
create function fixture.cash_board(actor int default 4,ship int default null,tab text default 'all',
  q text default '',carrier text default null,page int default 0) returns jsonb language sql as $$
 select public.gc_carrier_cash_board_v1(fixture.id(actor),fixture.id(ship),tab,q,carrier,page)
$$;
set local role anon;
select fixture.denied('select * from public.gc_carrier_cash_events','42501','the journal is private');
select fixture.denied('select * from public.gc_carrier_balances_v1','42501','balances are not public');
select fixture.denied('select fixture.cash_board()','42501','an API key is not a finance login');
set local role authenticated;
select fixture.denied('select fixture.cash_board()','42501','signed in users cannot supply staff identity');
select fixture.denied($q$select fixture.money(1001,901,0,'carrier','expected',100000,'BILL')$q$,'42501','no direct writes');
select fixture.denied('select * from public.gc_carrier_balances_v1','42501','no direct view access');
set local role service_role;
select fixture.denied('delete from public.gc_carrier_cash_events','42501','no delete');
select fixture.denied('update public.gc_carrier_cash_events set iqd=1','42501','no update');
select fixture.denied('select fixture.cash_board(8)','gc_forbidden','warehouse can ship but cannot see remittances');
select fixture.denied('select fixture.cash_board(6)','gc_forbidden','drivers cannot see remittances');
select fixture.denied($q$select fixture.money(1001,901,0,'carrier','expected',100000,'BILL',5)$q$,'gc_forbidden','read-only finance cannot write');
select fixture.check_ok(fixture.cash_board(5) @> '{"rows":[],"totals":{"shipments":0,"outstanding":0}}','empty finance view');

do $$ declare box public.cargo_packed_cartons;begin
  perform fixture.pack(61,1,7,301);
  select * into strict box from public.cargo_packed_cartons where item_id=fixture.id(61);
  perform public.gc_check_loading_v1(box.load_id,fixture.id(3),1,box.code,null);
  update public.cargo_loads set status='shipped',updated_by=fixture.id(3) where id=box.load_id;
  perform public.cargo_erbil_scan_v2(box.code,fixture.id(8),box.load_id,null,null);
  perform fixture.save(61,451,fixture.form(61,'forward'));
  update public.cargo_load_items set erbil_arrived_at=now() where id=fixture.id(61);
  perform fixture.ship_photo(901,451);
  perform fixture.ship_event(901,451,null,'send');
end $$;
select fixture.check_ok(fixture.cash_board(4,901) @> '{"leg":{"expected":null,"state":"unpriced","outstanding":null},"events":[]}',
  'existing waybill has no assumed value or receipt');
select fixture.check_ok(fixture.money(1001,901,0,'carrier','expected',100000,'BILL') @> '{"revision":1}', 'check waybill before arrival');
select fixture.check_ok(fixture.cash_board() @> '{"totals":{"outstanding":0,"in_transit":100000,"received":0}}','in transit is separate');
select fixture.denied($q$select fixture.money(1002,901,1,'carrier','received',70000,'RC1')$q$,'gc_conflict','dispatch is not delivery');
select fixture.ship_photo(902,451,'returned');
select fixture.ship_event(902,451,901,'returned');
select fixture.check_ok(fixture.cash_board() @> '{"totals":{"outstanding":0,"in_transit":0},"rows":[{"state":"returned","expected":100000}]}',
 'returned waybill leaves outstanding totals without deleting evidence');
select fixture.denied($q$select fixture.money(1002,901,1,'returned','received',70000,'RC1')$q$,'gc_conflict','no receipt on a return');
select fixture.save(61,452,fixture.form(61,'forward'));
select fixture.ship_photo(903,452);
select fixture.ship_event(903,452,null,'send');
select fixture.ship_photo(904,452);
select fixture.ship_event(904,452,903,'delivered');
select fixture.check_ok(fixture.cash_board(1,903) @> '{"leg":{"state":"unpriced","delivery":"delivered","revision":0,"received":0},"events":[]}',
  'confirmed delivery alone does not record a payment');
select fixture.denied($q$select fixture.money(1003,903,0,'carrier','expected',100000,'Bill-903')$q$,'gc_conflict','recheck delivery changed in another window');
select fixture.denied($q$select fixture.money(1003,903,0,'delivered','received',100000,'RC')$q$,'gc_conflict','need confirmed waybill amount');
select fixture.denied($q$select fixture.money(1003,903,0,'delivered','expected',0,'Bill-903')$q$,'gc_invalid','no implicit zero');
select fixture.denied($q$select fixture.money(1003,903,0,'delivered','expected',10000000000,'Bill-903')$q$,'gc_invalid','printed-label upper bound');
select fixture.check_ok(fixture.money(1003,903,0,'delivered','expected',100000,'Bill-903') @> '{"revision":1}', 'record goods only');
select fixture.denied($q$select fixture.money(1004,903,1,'delivered','expected',200000,'Bill-903')$q$,'gc_conflict','one confirmed value per dispatch');
select fixture.denied($q$select fixture.money(1004,903,0,'delivered','received',70000,'RC-01')$q$,'gc_conflict','stale writer stopped');
select fixture.check_ok(fixture.money(1004,903,1,'delivered','received',70000,'RC-01') @> '{"revision":2}', 'partial remittance');
select fixture.check_ok(fixture.money(1004,903,1,'delivered','received',70000,'RC-01') @> '{"replayed":true,"revision":2}', 'lost response reuses one receipt');
select fixture.denied($q$select fixture.money(1004,903,1,'delivered','received',70001,'RC-01')$q$,'gc_conflict','a retry must match');
select fixture.denied($q$select fixture.money(1004,903,1,'delivered','received',70000,'RC-01',2)$q$,'gc_conflict','replay is tied to the staff member');
select fixture.denied($q$select fixture.money(1005,903,2,'delivered','received',30000,'rc -01')$q$,'gc_duplicate_receipt','same receipt cannot be re-entered');
select fixture.denied($q$select fixture.money(1005,903,2,'delivered','received',30001,'RC-02')$q$,'gc_invalid','cannot overpay');
select fixture.check_ok(fixture.cash_board(4,null,'due','ship-903','example courier') @>
 '{"totals":{"shipments":1,"expected":100000,"received":70000,"outstanding":30000,"due":1},"rows":[{"state":"partial","gc":"GC-340","outstanding":30000}]}',
  'carrier owes exactly the merchandise difference without fee deduction');
select fixture.check_ok(fixture.cash_board(4,null,'all','GC-340') @> '{"totals":{"shipments":2,"outstanding":30000}}' and
 fixture.cash_board(4,null,'all','%') @> '{"rows":[]}', 'code search includes both waybills with literal filters');
select fixture.check_ok(fixture.money(1005,903,2,'delivered','received',30000,'RC-02') @> '{"revision":3}', 'full settlement');
select fixture.check_ok(fixture.cash_board(5,903) @> '{"leg":{"state":"settled","outstanding":0,"received":100000}}'
 and fixture.cash_board(1,null,'due') @> '{"rows":[]}', 'settled waybill leaves due list');
select fixture.denied($q$select fixture.money(1006,903,3,'delivered','void',null,'Wrong receipt',4,1005)$q$,'gc_forbidden','accountant cannot reverse');
select fixture.denied($q$select fixture.money(1006,903,3,'delivered','void',null,'Wrong receipt',1,1003)$q$,'gc_conflict','cannot reverse value before receipts');
select fixture.check_ok(fixture.money(1006,903,3,'delivered','void',null,'Wrong receipt',2,1005) @> '{"revision":4}', 'manager records reversal with reason');
select fixture.check_ok(fixture.cash_board(5,903) @> '{"leg":{"state":"partial","outstanding":30000},"events":[{"kind":"void","reversed_entry":3},{"revision":3,"voided_by":4}]}',
 'reversal reopens the remainder, never overwrites history');
select fixture.check_ok(fixture.money(1007,903,4,'delivered','received',30000,'RC-02') @> '{"revision":5}', 'voided reference may be corrected');
-- The independent fixture owner verifies unrelated tables after the role tests.
reset role;
select fixture.check_ok((select count(*)=6 from public.gc_carrier_cash_events)
 and (select count(*)=6 from public.staff_activity_log where action like 'finance.carrier_%')
 and not exists(select from public.gc_finance_requests)
 and (select count(*)=2 from public.gc_iraq_results),'each event has one audit entry, no side effects on finance or deliveries');
-- Two item types sharing one physical carton and the same transfer number
-- as another waybill must not multiply either amount.
set local role service_role;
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
  perform fixture.ship_photo(905,453);
  perform fixture.ship_event(905,453,null,'send');
  perform fixture.money(1010,905,0,'carrier','expected',168750,'SHIP-905');
  perform fixture.ship_photo(906,453);
  perform fixture.ship_event(906,453,905,'delivered');
  perform fixture.money(1011,905,1,'delivered','received',100000,'RC-02');
  perform fixture.check_ok(fixture.cash_board(4,905) @>
    '{"leg":{"lines":2,"state":"partial","outstanding":68750,"expected":168750,"received":100000}}',
    'two cargo types on a waybill count once');
  perform fixture.check_ok(fixture.cash_board(4,null,'due','','example courier') @>
    '{"totals":{"expected":268750,"received":200000,"outstanding":68750,"shipments":3,"due":1}}',
    'carrier totals include each waybill once and exclude the return');
end $$;
reset role;
-- A mixed result must not represent a whole, confirmed amount. Simulate
-- an interrupted settlement by unlinking one fixture member only.
update public.gc_iraq_members set result_id=null where shipment_id=fixture.id(905) and item_id=fixture.id(63);
set local role service_role;
select fixture.check_ok(fixture.cash_board(4,905) @> '{"leg":{"state":"review","outstanding":null}}'
 and fixture.cash_board(4,null,'review') @> '{"totals":{"review":1,"outstanding":0}}','partial custody requires review');
select fixture.denied($q$select fixture.money(1012,905,2,'review','received',100,'RC-03')$q$,'gc_conflict','no collection on a mixed outcome');
reset role;
update public.staff set active=false where id=fixture.id(4);
set local role service_role;
select fixture.denied('select fixture.cash_board(4)','gc_forbidden','inactive accountant cannot read');
select fixture.denied($q$select fixture.money(1012,905,2,'review','received',100,'RC-03')$q$,'gc_forbidden','inactive accountant cannot post');
rollback;
