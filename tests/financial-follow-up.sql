-- Full native business views plus fixture accounting entries, local socket only.
\ir support/finance-fixture.sql
\ir ../supabase/migrations/20261221012818_dispatch_verification.sql
\ir ../supabase/migrations/20261221013356_activate_verified_departures.sql
\ir ../supabase/migrations/20261224193959_departure_with_reason.sql
set local role anon;
select fixture.denied('select * from public.gc_due_reminders','42501','reminders private');
select fixture.denied('select fixture.margin()','42501','margins private');
set local role authenticated;
select fixture.denied('select fixture.day_review()','42501','no direct cash RPC');
select fixture.denied('select * from public.gc_cash_day_reviews','42501','signatures private');
set local role service_role;
select fixture.denied('select fixture.day_review(3)','gc_forbidden','warehouse cannot view drawer review');
select fixture.denied('select fixture.day_review(4,1001,repeat(''1'',64))','gc_forbidden','counter cannot sign off as manager');
select fixture.denied('select public.gc_branch_month_v1(fixture.id(6),fixture.today())','gc_forbidden','driver cannot view profit');
select fixture.check_ok(fixture.day_review() @> '{"ready":false,"used":0}','unused empty drawers cannot manufacture a sign-off');
reset role;
insert into public.ledger_cash_entries values(fixture.id(500),'hawler','IQD',500,fixture.today(),'in',fixture.id(4));
set local role service_role;
select fixture.check_ok(fixture.day_review() @> '{"used":1,"recount":1,"ready":false}', 'drawer in use needs a count');
select fixture.recount(490,1002);
select fixture.check_ok(fixture.day_review() @> '{"mismatch":1,"ready":false}', 'difference blocks approval');
select fixture.denied('select fixture.day_review(1,1003,fixture.day_review()->>''version'')','gc_missing_checks','server blocks unresolved difference');
select fixture.recount(500,1004);
select fixture.check_ok(fixture.day_review() @> '{"ready":true,"mismatch":0}', 'recount balances the drawer');
select fixture.denied('select fixture.day_review(1,1005,repeat(''1'',64))','gc_conflict','cannot sign a stale view');
do $$ declare v text:=fixture.day_review()->>'version';
begin
 perform fixture.check_ok(fixture.day_review(1,1006,v)->>'saved'=fixture.id(1006)::text,'manager signs');
 perform fixture.check_ok(fixture.day_review(1,1006,v)->>'saved'=fixture.id(1006)::text,'network retry safe');
 perform fixture.check_ok((select count(*)=1 from public.gc_cash_day_reviews) and (select count(*)=1 from public.ledger_cash_entries),'review creates no cash entries');
 perform fixture.check_ok(fixture.day_review() @> '{"changed":false,"ready":true}' and fixture.day_review()->>'signed_at' is not null,'summary includes latest signature');
end $$;
reset role;
insert into public.ledger_cash_entries values(fixture.id(501),'hawler','IQD',10,fixture.today(),'out',fixture.id(4));
select fixture.check_ok(fixture.day_review() @> '{"ready":false,"changed":true,"recount":1}', 'late posting invalidates prior review');
select fixture.recount(490,1007);
insert into public.ledger_cash_entries values(fixture.id(502),null,'USD',20,fixture.today(),'out',null);
select fixture.check_ok(fixture.day_review() @> '{"unmatched":1,"ready":false}', 'unassigned payment never vanishes');
select fixture.check_ok(fixture.margin() @> '{"branches":[{"branch":"hawler","cash":[{"currency":"IQD","spent":10,"received":500}]},{"branch":"unknown","cash":[{"spent":20}]}]}','branch cash shown separately, no revenue assumed for Erbil');

-- Exercise the finance report with the warehouse rules installed in the same database.
set local role service_role;
select fixture.denied($close$update public.cargo_loads set status='closed' where id=fixture.id(51)$close$,
  'gc_loading_incomplete','financial close cannot skip dispatch verification');
select fixture.check_ok(count(*)=7 and bool_and(public.gc_check_loading_v1(load_id,fixture.id(3),1,tracking_number,null)->>'result'='loaded'),
  'each outbound label verified before settlement') from public.cargo_parcels where load_id=fixture.id(51);
update public.cargo_loads set updated_by=fixture.id(3),status='shipped' where id=fixture.id(51);
update public.cargo_loads set updated_by=fixture.id(8),status='arrived',arrived_at=now() where id=fixture.id(51);
update public.cargo_parcels set erbil_scanned_at=now(),erbil_scanned_by=fixture.id(8) where load_id=fixture.id(51);
reset role;
-- One oldest load is partially paid. A void cannot clear arrears.
update public.cargo_load_items set erbil_arrived_at=now()-interval '30 days',amount_usd=100,rate_usd_per_kg=40 where id=fixture.id(61);
update public.cargo_loads set opened_at=now()-interval '32 days',status='closed',closed_at=now(),final_cost_usd=40 where id=fixture.id(51);
insert into public.cargo_payments values(fixture.id(71)::text,25,null),(fixture.id(71)::text,50,now());
insert into public.cargo_load_items(id,load_id,directory_customer_id,gc_code,erbil_arrived_at,amount_usd)
 select fixture.id(1000+n),fixture.id(52),fixture.id(71),'GC-340',now()-make_interval(days=>n),10 from unnest(array[6,7,14,15,29])n;
select fixture.check_ok((select due7=20 and due15=20 and due30=75 and reminder=30 and total=125 from public.gc_debt_aging where gc_code='GC-340'),'7/15/30 bands distinct, FIFO partial, void excluded');
select fixture.check_ok((select accounts=1 and overdue=115 from public.gc_due_reminders where currency='USD' and reminder=30),'account once at oldest threshold, younger charges excluded');
insert into public.shipments(id,customer_gc_code,currency,total_amount) values(fixture.id(700),'GC-799','AED',500);
insert into public.shipment_invoices(id,shipment_id,currency,total,paid_total,invoice_date,status)
  values(fixture.id(701),fixture.id(700)::text,'AED',500,100,fixture.today()-15,'partially_paid');
select fixture.check_ok((select count(*)=1 and sum(total)=400 and max(reminder)=15 from public.gc_debt_aging where currency='AED'),'invoice replaces shipment and keeps native currency');
insert into public.shipment_invoices(id,currency,total,invoice_date,status)
 values(fixture.id(702),'IQD',1000,fixture.today()-7,'overdue'),(fixture.id(703),'IQD',10000,null,'issued');
select fixture.check_ok((select accounts=1 and overdue=1000 from public.gc_due_reminders where currency='IQD' and reminder=7),'no invented due date on undated invoice');

insert into public.company_cost_entries(id,branch,currency,amount) values(fixture.id(610),'dubai','AED',36),(fixture.id(611),'dubai','USD',8);
insert into public.gc_load_expenses(id,load_id,company_cost_id,description,amount,currency,units_per_usd,staff_id)
 values(fixture.id(612),fixture.id(51),fixture.id(610),'Customs',36,'AED',3.6,fixture.id(4));
set local role service_role;
select fixture.check_ok(fixture.margin() @> '{"branches":[{"branch":"dubai","loads":1,"billed":100,"carrier":40,"expenses":10,"direct_net":50,"after_overhead":42,"overhead":[{"currency":"USD","amount":8}]}]}',
  'linked AED cost converted once, USD overhead once');
reset role;
insert into public.company_cost_entries(id,branch,currency,amount) values(fixture.id(613),null,'IQD',800);
select fixture.check_ok(fixture.margin() @> '{"branches":[{"branch":"dubai","direct_net":50,"after_overhead":null},{"branch":"unknown","overhead":[{"currency":"IQD","amount":800}]}]}','unknown operating expense blocks false final profit');
update public.cargo_loads set final_cost_usd=null,carrier_rates='{"Type A":16}' where id=fixture.id(51);
select fixture.check_ok((select net=50 and confidence='estimate' from public.gc_cargo_margins where id=fixture.id(51)),'tariff is explicitly provisional even after close');
update public.cargo_loads set final_cost_usd=40 where id=fixture.id(51);
insert into public.gc_finance_requests values(fixture.id(615),'expense',null,30,3,fixture.today(),fixture.id(51));
select fixture.check_ok((select waiting=1 and awaiting_usd=10 and confidence='pending' and net=50 from public.gc_cargo_margins where id=fixture.id(51)),'unapproved expense withheld from final total');
select fixture.check_ok(fixture.margin() @> '{"branches":[{"branch":"dubai","direct_net":null,"incomplete":1}]}','pending costs never presented as final');
rollback;
