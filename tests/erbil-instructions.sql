\ir support/erbil-fixture.sql
\ir ../supabase/migrations/20261228181311_erbil_release_counts.sql
\ir ../supabase/migrations/20261228195232_portal_warehouse_release.sql
set local role anon;
select fixture.denied('select * from public.gc_erbil_portal_release_v1','42501','no direct guest release checks');
select fixture.denied('select * from public.gc_erbil_handover_batches_v1','42501','guest cannot see readiness');
set local role authenticated;
select fixture.denied('select * from public.gc_erbil_portal_release_v1','42501','no direct customer release checks');
select fixture.denied('select * from public.gc_erbil_handover_totals_v1','42501','no direct dashboard reads');

-- A weigh-in is not a scan. Test the two dashboards with 5/7 scans,
-- an undecided customer, a confirmed choice, a damaged/held unit and release.
savepoint seven;
set local role service_role;
do $$
declare l uuid:=fixture.id(51); i uuid:=fixture.id(61); n int;
begin
  for n in 1..7 loop
    perform public.gc_check_loading_v1(l,fixture.id(3),1,'JTE3000000'||lpad(n::text,4,'0'),null);
  end loop;
  update public.cargo_loads set status='shipped',updated_by=fixture.id(3) where id=l;
  for n in 1..5 loop
    perform public.cargo_erbil_scan_v2('JTE3000000'||lpad(n::text,4,'0'),fixture.id(8),l,null,null);
  end loop;
  update public.cargo_load_items set erbil_arrived_at=now() where id=i;
  perform fixture.check_ok((select ready_lines=0 and review_lines=1 from public.gc_erbil_handover_totals_v1 where load_id=l),'five of seven must wait');
  for n in 6..7 loop
    perform public.cargo_erbil_scan_v2('JTE3000000'||lpad(n::text,4,'0'),fixture.id(8),l,null,null);
  end loop;
  perform fixture.check_ok((select ready_lines=0 and decision_lines=1 from public.gc_erbil_handover_totals_v1 where load_id=l),'seven scans still need a decision');
  perform fixture.check_ok(not exists (select 1 from public.gc_erbil_portal_release_v1 where item_id=i and warehouse_ready),'no release before choice');
  perform fixture.save(61,491,fixture.form(61,'pickup'));
  perform fixture.check_ok((select warehouse_ready and mode='pickup' from public.gc_erbil_portal_release_v1 where item_id=i),'confirmed pickup');
  perform fixture.check_ok((select ready_lines=1 and decision_lines=0 from public.gc_erbil_handover_totals_v1 where load_id=l),'one verified line');
  insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,reason,actor)
    values (fixture.id(492),fixture.id(101),'JTE30000000001','hawler','hold','Review',fixture.id(8));
  perform fixture.check_ok((select not warehouse_ready from public.gc_erbil_portal_release_v1 where item_id=i),'no pickup even though all seven are scanned');
  perform fixture.check_ok((select stage='blocked' from public.gc_erbil_handover_batches_v1 where item_id=i),'warehouse hold');
  insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,reason,actor)
    values (fixture.id(493),fixture.id(101),'JTE30000000001','hawler','resolved','Resolved',fixture.id(8));
  perform fixture.check_ok((select ready_lines=1 from public.gc_erbil_handover_totals_v1 where load_id=l),'resolved stock hold');
  perform fixture.check_ok((select warehouse_ready from public.gc_erbil_portal_release_v1 where item_id=i),'pickup available after stock check');
end $$;
rollback to seven;
set local role service_role;
select fixture.check_ok(fixture.see(61)->>'available'='false','No choice before Erbil receipt');
select fixture.check_ok(fixture.queue()->>'total'='0','No unreceived goods queued');

set local role anon;
select fixture.denied('select * from public.gc_erbil_requests','42501','private instructions inaccessible');
select fixture.denied('select fixture.queue()','42501','no anonymous queue');
set local role authenticated;
select fixture.denied('select fixture.see(61)','42501','no direct customer RPC');
select fixture.denied('select * from public.gc_erbil_current_v1','42501','no direct access to contacts');
select fixture.denied('select fixture.proof(61,401)','42501','no direct handover');
set local role service_role;
select fixture.denied('select fixture.queue(''all'','''','''',3)','gc_forbidden','Dubai cannot read destinations');
select fixture.denied('select fixture.see(61,4)','gc_forbidden','finance cannot read contacts');
select fixture.denied('select fixture.see(61,6)','gc_forbidden','driver cannot browse instructions');
select fixture.denied('select fixture.see(65)','gc_forbidden','customer cannot open another account');
select fixture.denied('select public.gc_erbil_choice_v1(fixture.id(772),fixture.id(71),null,fixture.id(61),null,null)',
  'gc_forbidden','account identity rechecked');
select fixture.denied('select fixture.save(61,400,fixture.form(61,''hold''))','gc_invalid','no early writes');
do $$ declare b public.cargo_packed_cartons; js jsonb; old_value jsonb;
begin
  perform fixture.pack(61,1,7,301);
  select * into b from public.cargo_packed_cartons where item_id=fixture.id(61);
  perform public.gc_check_loading_v1(b.load_id,fixture.id(3),1,b.code,null);
  update public.cargo_loads set status='shipped',updated_by=fixture.id(3) where id=b.load_id;
  perform fixture.check_ok(fixture.see(61)->>'available'='false','no choice while in transit');
  perform public.cargo_erbil_scan_v2(b.code,fixture.id(8),b.load_id,null,null);
  js:=fixture.see(61);
  perform fixture.check_ok(js @> '{"available":true,"ready":false,"expected":1,"scanned":1,"lines":1,"pieces":7}',
    'customer can request after receipt before weighing');
  old_value:=fixture.form(61,'forward');
  perform fixture.check_ok(fixture.queue('waiting')->>'total'='1','one decision pending');
  perform fixture.check_ok(fixture.save(61,401,fixture.form(61,'hold')) @> '{"replayed":false}', 'customer hold saved');
  perform fixture.check_ok(fixture.save(61,401,(old_value||'{"mode":"hold","customer_pays":false}'::jsonb)
    -'city'-'address'-'phone'-'recipient') @> '{"replayed":true}', 'same key retry has no duplicate');
  perform fixture.denied(format('select fixture.save(61,401,%L)',old_value),'gc_conflict','same key with changed intent');
  perform fixture.denied(format('select fixture.save(61,402,%L)',old_value),'gc_conflict','stale staff or portal form rejected');
  update public.cargo_load_items set erbil_arrived_at=now() where id=b.item_id;
  perform fixture.check_ok((select ready_lines=0 and held_lines=1 from public.gc_erbil_handover_totals_v1 where load_id=b.load_id),'held carton never ready');
  perform fixture.check_ok(fixture.see(61) @> '{"current":{"mode":"hold","source":"portal","customer_pays":false},"ready":true}',
    'portal actor cannot impersonate phone operator');
end $$;
select fixture.denied('update public.gc_erbil_requests set mode=''pickup''','42501','immutable requests');
select fixture.denied('delete from public.gc_erbil_request_items','42501','immutable coverage');
select fixture.denied('update public.cargo_load_items set delivered_at=now() where id=fixture.id(61)','gc_on_hold','quick delivery protected');
select fixture.denied('update public.cargo_parcels set delivered_at=now() where item_id=fixture.id(61)','gc_on_hold','parcel delivery protected');
select fixture.denied('select * from public.cargo_deliver_v1(array[fixture.id(61)],fixture.id(8),null,null,''[]'')','gc_on_hold','legacy handover protected');
select fixture.denied('update public.cargo_loads set status=''closed'' where id=fixture.id(51)','gc_choice_changed','cannot close a load under a hold');
select fixture.denied('update public.cargo_load_items set directory_customer_id=fixture.id(72) where id=fixture.id(61)',
  'gc_choice_changed','no reassignment of held goods');
select fixture.denied('select fixture.proof(61,401)','gc_on_hold','proof cannot release hold');
select fixture.denied('select fixture.plan(61,800,''D1'')','gc_on_hold','held goods cannot be assigned');
select fixture.check_ok(fixture.trips()->'rows'='[]' and fixture.queue('hold') @> '{"total":1,"counts":{"next":0}}','no route while waiting for next load');
select fixture.denied('select fixture.save(61,402,fixture.form(61,''forward'')||''{"customer_pays":false}'')',
  'gc_invalid','delivery cost must be explicitly accepted');
select fixture.denied('select fixture.save(61,402,fixture.form(61,''forward'')||''{"phone":"1234"}'')','gc_invalid','Iraqi mobile required');
select fixture.denied('select fixture.save(61,402,fixture.form(61,''forward'')||''{"city":{}}'')','gc_invalid','no nested values instead of a city');
select fixture.denied('select fixture.save(61,402,fixture.form(61,''forward'')-''address'')','gc_invalid','address required');
select fixture.denied('select fixture.save(61,402,fixture.form(61,''pickup'')||''{"confirmed":false}'',8)','gc_invalid','staff records explicit request only');
select fixture.denied('select fixture.save(61,402,fixture.form(61,''pickup'')||''{"source":"portal"}'',8)','gc_invalid','staff cannot impersonate customer');
select fixture.denied('select fixture.save(61,402,fixture.form(61,''pickup'')||''{"combine":true}'')','gc_conflict','no invisible combination');

-- Inside the fixture now() is constant. Date the prior hold one day earlier.
reset role;
update public.gc_erbil_requests set created_at=now()-interval '1 day' where id=fixture.id(401);
set local role service_role;
do $$ declare b public.cargo_packed_cartons; js jsonb; saved jsonb;
begin
  update public.cargo_load_items set customer_label='Same name' where load_id=fixture.id(53);
  perform fixture.pack(63,15,21,305);
  select * into b from public.cargo_packed_cartons where request_id=fixture.id(305);
  perform public.gc_check_loading_v1(b.load_id,fixture.id(3),1,b.code,null);
  perform public.gc_check_loading_v1(b.load_id,fixture.id(3),1,'JTE30000000022',null);
  update public.cargo_loads set status='shipped',shipped_at=now(),updated_by=fixture.id(3) where id=b.load_id;
  perform public.cargo_erbil_scan_v2('JTE30000000022',fixture.id(8),b.load_id,null,null);
  update public.cargo_load_items set erbil_arrived_at=clock_timestamp() where id=fixture.id(65);
  perform fixture.check_ok(fixture.queue('next')->>'total'='0' and fixture.see(63)->>'available'='false',
    'arrival for a different account on the next load is ignored');
  perform public.cargo_erbil_scan_v2(b.code,fixture.id(8),b.load_id,null,null);
  update public.cargo_load_items set erbil_arrived_at=clock_timestamp() where id=fixture.id(63);
  perform fixture.check_ok((select stage='incomplete' and lines=2 from public.gc_erbil_handover_batches_v1
    where fixture.id(63)=any(items)),'complete carton waits for its second line');
  update public.cargo_load_items set erbil_arrived_at=clock_timestamp() where load_id=b.load_id;
  js:=fixture.see(64);
  perform fixture.check_ok(js @> '{"lines":2,"expected":1,"scanned":1,"ready":true,"held":[{"code":"D1"}]}'
    and js->>'version'=fixture.see(63)->>'version','shared carton appears once for both lines and names never merge');
  perform fixture.check_ok(fixture.queue('next') @> '{"total":1,"counts":{"hold":1,"all":3,"next":1}}'
    and fixture.see(61) @> '{"next":{"code":"D3"},"current":{"mode":"hold"}}','next load identified, previous one stays held');
  perform fixture.check_ok(fixture.queue('waiting','','gc340')->>'total'='1' and fixture.queue('all','','Same name')->>'total'='2',
    'search by account, name and status');
  perform fixture.check_ok(fixture.save(63,403,fixture.form(63,'pickup'),8) @> '{"replayed":false}', 'staff recorded request from phone');
  perform fixture.check_ok((select ready_lines=2 and decision_lines=1 from public.gc_erbil_handover_totals_v1 where load_id=b.load_id),'two confirmed lines, one other customer pending');
  perform fixture.check_ok(fixture.see(64) @> '{"current":{"mode":"pickup","source":"phone"}}'
    and fixture.see(61)->>'is_held'='true' and fixture.see(65,8)->'current'='null'::jsonb,
    'no implicit release, split carton or other customer leakage');
  perform fixture.check_ok(fixture.see(63,1)#>>'{history,0,operator}'='Fixture 8'
    and fixture.see(63)#>>'{history,0,operator}' is null, 'operator visible to staff only');
  perform fixture.denied('select fixture.plan(63,800,''D3'')','gc_pickup_only','office pickup cannot be routed');
  saved:=fixture.form(63,'forward')||'{"combine":true}'::jsonb;
  perform fixture.save(61,404,fixture.form(61,'hold')||'{"source":"whatsapp"}',7);
  perform fixture.denied(format('select fixture.save(63,405,%L)',saved),'gc_conflict','reconfirm when an older held request changes');
  saved:=fixture.form(63,'forward')||'{"combine":true}'::jsonb;
  perform fixture.save(63,405,saved);
  perform fixture.check_ok((select count(*)=3 from public.gc_erbil_request_items where request_id=fixture.id(405))
    and fixture.see(61) @> '{"current":{"mode":"forward","combined":true,"customer_pays":true,"city":"Duhok"}}'
    and fixture.see(64)->'held'='[]' and fixture.see(65,8)->'current'='null'::jsonb,'only opted-in loads combined in one revision');
  js:=fixture.queue('forward','Duhok');
  perform fixture.check_ok(js @> '{"total":2,"counts":{"forward":2,"hold":0,"waiting":1,"next":0},"cities":["Duhok"]}'
    and fixture.queue('forward','Erbil')->>'total'='0' and js::text not like '%Example%' and js::text not like '%+964%',
    'city filter and counts without addresses and phones');
  perform fixture.check_ok(fixture.see(61,8)#>>'{current,phone}'='+9647500000001'
    and fixture.see(61)#>>'{current,address}'='Example Street 21','contact details on authorized detail only');
end $$;
select fixture.denied('select * from public.cargo_deliver_v1(array[fixture.id(61)],fixture.id(8),null,null,''[]'')',
  'gc_choice_changed','legacy action cannot silently mark forwarded goods delivered');
select fixture.denied('select fixture.proof(61,403,''Carrier'')','gc_choice_changed','stale approval cannot deliver');
select fixture.denied('select fixture.proof(61,405)','gc_invalid','carrier required for direct forwarding');
select fixture.denied('select fixture.proof(61,405,''Carrier'',6)','gc_forbidden','driver must follow the assigned trip');
select fixture.denied('select fixture.plan(61,800,''D1'')','gc_choice_changed','cannot use a stale route form');
select fixture.denied('select fixture.plan(61,800,''D1'',405,''Wrong city'')','gc_choice_changed','destination cannot be overridden');

savepoint before_trip;
reset role;
insert into auth.users(id,email,email_confirmed_at) values(fixture.id(9),'driver9@example.invalid',now());
insert into public.staff(id,email,role,branch,active,full_name)
  values(fixture.id(9),'driver9@example.invalid','driver','hawler',true,'Other driver');
set local role service_role;
do $$ declare js jsonb; stop_id uuid; proof_id uuid:=fixture.id(803); pin text; result jsonb;
begin
  js:=fixture.trips();
  perform fixture.check_ok(js->'rows' @> jsonb_build_array(jsonb_build_object('instruction',fixture.id(405),'destination','Duhok'))
    and js::text not like '%+964%' and js::text not like '%Example%','route candidates contain only the approved city');
  perform fixture.check_ok((select ready_lines=1 from public.gc_erbil_handover_totals_v1 where load_id=fixture.id(51)),'seven inner parcels count as one line');
  perform fixture.plan(61,800,'D1',405,'Duhok');
  perform fixture.check_ok((select ready_lines=0 and assigned_lines=1 from public.gc_erbil_handover_totals_v1 where load_id=fixture.id(51)),'assigned to a driver');
  perform fixture.check_ok(fixture.see(61)->>'assigned'='true','driver assignment freezes changes');
  perform fixture.denied('select fixture.save(61,406,fixture.form(61,''hold''))','gc_conflict','assigned order cannot change');
  perform fixture.denied('select fixture.proof(61,405,''Carrier'')','gc_choice_changed','counter cannot bypass an assigned driver');
  perform fixture.denied('select fixture.trips(9,800)','gc_forbidden','unassigned driver cannot read another address');
  js:=fixture.trips(6,800);
  perform fixture.check_ok(js#>>'{rows,0,forward,address}'='Example Street 21'
    and js#>>'{rows,0,forward,phone}'='+9647500000001' and js#>>'{rows,0,forward,customer_pays}'='true',
    'assigned driver has current directions and payment responsibility');
  stop_id:=(js#>>'{rows,0,id}')::uuid;
  perform public.gc_trip_update(fixture.id(6),fixture.id(801),fixture.id(800),'out',stop_id,0,'{}');
  insert into public.gc_evidence_intents(id,actor,purpose,subject,sha256,bytes,path)
    values(proof_id,fixture.id(6),'delivery',stop_id,repeat('1',64),500,
      'cargo/delivery/'||proof_id::text||'/'||repeat('1',64)||'.jpg');
  pin:=public.gc_receipt_request_v1(fixture.id(771),fixture.id(71),fixture.id(61),true)->>'pin';
  result:=public.gc_receipt_deliver_v1(fixture.id(6),pin,null,null,null,null,fixture.id(800),proof_id,stop_id,1,
    jsonb_build_object('photo',proof_id,'receiver','Example recipient'));
  perform fixture.check_ok(result->>'saved'=proof_id::text and (select bool_and(delivered_at is not null)
    from public.cargo_parcels where item_id=fixture.id(61)),'assigned route proof and optional PIN complete together');
  js:=fixture.trips(6,800);
  perform fixture.check_ok(js#>>'{rows,0,status}'='delivered' and js#>>'{rows,0,forward}' is null
    and js::text not like '%+964%' and js::text not like '%Example Street%','no contact on completed route');
  perform fixture.check_ok(fixture.see(61) @> '{"available":false,"delivered":true}' and fixture.queue('forward')->>'total'='1',
    'delivered line leaves active requests');
end $$;
rollback to before_trip;

savepoint direct;
select fixture.check_ok(fixture.proof(61,405,'Carrier')#>>'{items,0,delivery_driver}'='Carrier',
  'explicit proof handover to named carrier');
select fixture.check_ok(coalesce(current_setting('gc.erbil_handover',true),'')='','approval is transaction local and cleared');
rollback to direct;

select fixture.save(61,406,fixture.form(61,'pickup')||'{"source":"office"}',8);
select fixture.check_ok(fixture.see(61) @> '{"current":{"mode":"pickup","customer_pays":false,"phone":null,"address":null}}'
 and fixture.see(61)::text not like '%Example Street%' and fixture.see(61)::text not like '%+964%',
 'office request replaces forwarding without leaking old contact');
select fixture.denied('select fixture.proof(61,406,''Carrier'')','gc_pickup_only','no driver on pickup');
select fixture.denied('select fixture.proof(61,405)','gc_choice_changed','old courier approval is invalid');
select fixture.denied('select public.gc_erbil_handover_v1(array[fixture.id(61),fixture.id(63)],fixture.id(8),null,
 ''Customer'',''[{}]'',null,jsonb_build_object(fixture.id(61)::text,fixture.id(406),fixture.id(63)::text,fixture.id(405)))',
 'gc_choice_changed','cannot combine unrelated requests on handover');
do $$ declare pin text; proof jsonb;
begin
  pin:=public.gc_receipt_request_v1(fixture.id(771),fixture.id(71),fixture.id(61),true)->>'pin';
  perform fixture.denied('select fixture.proof(61,406)','gc_receipt_required','pickup honors existing PIN requirement');
  perform fixture.check_ok(fixture.proof(61,406,null,8,case when pin='12345678' then '23456789' else '12345678' end)
    @> '{"mismatch":true}' and fixture.see(61)->>'available'='true','wrong code does not release a pickup');
  proof:=fixture.proof(61,406,null,8,pin);
  perform fixture.check_ok(not exists(select 1 from public.gc_erbil_handover_totals_v1 where load_id=fixture.id(51)),'no delivered row remains');
  perform fixture.check_ok(proof#>>'{items,0,id}'=fixture.id(61)::text and (select count(*)=7 from public.cargo_parcels
    where delivered_at is not null),'pickup verifies and hands over the seven pieces only');
  perform fixture.check_ok(fixture.see(61)->>'delivered'='true' and fixture.see(63)->>'available'='true','other loads stay open');
  perform fixture.denied('select fixture.proof(61,406)','gc_choice_changed','cannot deliver twice');
end $$;
reset role;
select fixture.check_ok((select count(*)=0 from public.gc_finance_requests) and
  (select sum(amount_usd)=37.5 from public.cargo_load_items),'instructions never affect bills or create charges');

-- Walk-ins are isolated by item, even with identical text on both labels.
insert into public.cargo_loads(id,load_code,origin,status,arrived_at)
  values(fixture.id(55),'W5','china','arrived',now());
insert into public.cargo_load_items(id,load_id,customer_label,item_type,boxes,erbil_arrived_at)
  select fixture.id(n),fixture.id(55),'Walk in','A',1,now() from generate_series(81,82) n;
set local role service_role;
select fixture.check_ok(fixture.queue('waiting','','Walk in')->>'total'='2','walk-ins with matching labels are not grouped');
select fixture.denied('select fixture.see(81)','gc_forbidden','portal cannot claim a walk-in by name');
select fixture.save(81,410,fixture.form(81,'hold'),8);
select fixture.check_ok(fixture.see(82,8) @> '{"held":[],"current":null}' and fixture.see(81,8)->>'is_held'='true',
  'different walk-in goods never become a follow-on shipment');
select fixture.denied('select fixture.save(82,411,fixture.form(82,''forward'')||''{"combine":true}'',8)',
  'gc_invalid','walk-ins cannot include other holds by name');
select fixture.check_ok((select count(*)=1 from public.gc_erbil_release_v1 where item_id in (fixture.id(81),fixture.id(82))),
  'only the requested walk-in is blocked');
select fixture.denied('select fixture.save(82,412,fixture.form(82,''forward'')||''{"p_actor":2}'',8)',
  'gc_invalid','unexpected identity fields rejected');
select fixture.denied('select fixture.save(82,412,fixture.form(82,''hold'')||''{"phone":"12345678"}'',8)',
  'gc_invalid','held orders do not retain contact fields');
reset role;
rollback;
