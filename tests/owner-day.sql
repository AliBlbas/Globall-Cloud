-- Shared disposable test database. No logins, names or figures are from the site.
\ir support/finance-fixture.sql
alter table public.cargo_parcels add column created_by uuid;
update public.cargo_parcels set created_at=now()-interval '2 days';
update public.cargo_parcels set created_at=now(),created_by=fixture.id(3) where item_id=fixture.id(61);
\ir support/owner-fixture.sql
\ir ../supabase/migrations/20261221012818_dispatch_verification.sql
\ir ../supabase/migrations/20261221013356_activate_verified_departures.sql
\ir ../supabase/migrations/20261224193959_departure_with_reason.sql
\ir ../supabase/migrations/20261221012835_owner_daily_activity.sql
\ir ../supabase/migrations/20261221094208_owner_branch_day.sql
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(:'gc_private_access_ok'::boolean,'day grants survive a safe restore');
savepoint receipt_access;
\ir ../supabase/migrations/20261221012826_customer_parcel_journey.sql
savepoint receipt_defaults;
grant all on public.gc_receipt_codes to anon,authenticated,service_role;
grant execute on function public.gc_receipt_request_v1(uuid,uuid,uuid,boolean) to authenticated,anon;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_operations_access_ok'::boolean,'overbroad handover grants rejected before compare');
\set gc_applying_restore 1
\ir ../scripts/backup/restored-access.sql
\unset gc_applying_restore
select fixture.check_ok(:'gc_operations_access_ok'::boolean,'restored token table and issue API restricted');
select fixture.check_ok(has_column_privilege('service_role','public.gc_receipt_codes','verified_at','update')
 and not has_column_privilege('service_role','public.gc_receipt_codes','issued_to','update'),'restore preserves only necessary token updates');
rollback to receipt_defaults;
rollback to receipt_access;
savepoint broad_target_defaults;
grant execute on function public.gc_check_loading_v1(uuid,uuid,int,text,uuid),public.gc_day_review_v1(uuid,date,uuid,text) to anon,authenticated;
grant all on public.gc_loading_departures,public.gc_loading_checks,public.gc_cargo_margins,public.gc_cash_day_reviews to anon,authenticated,service_role;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'read-only check rejects target API defaults');
\set gc_applying_restore 1
\ir ../scripts/backup/restored-access.sql
\unset gc_applying_restore
select fixture.check_ok(:'gc_private_access_ok'::boolean,'restore resets direct API privileges on operations');
select fixture.check_ok(not has_table_privilege('service_role','public.gc_loading_checks','UPDATE,DELETE')
  and has_column_privilege('service_role','public.gc_loading_checks','voided_at','UPDATE'),'only scan invalidation fields can be corrected');
grant update(fingerprint) on public.gc_cash_day_reviews to authenticated;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'even an unexpected field privilege fails comparison');
rollback to broad_target_defaults;
savepoint unsafe;
grant execute on function public.gc_owner_day_v1() to service_role;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'unsafe restore detected');
rollback to unsafe;
-- Minimal domestic tables. The integration pilot covers real carrier bookings.
create table public.gc_iraq_shipments(id uuid,sent_at timestamptz);
create table public.gc_iraq_members(shipment_id uuid,result_id uuid);
create table public.gc_iraq_results(id uuid,state text,finished_at timestamptz);
create view public.gc_erbil_followup_v1 as
  select 'unsent'::text as attention, 'forward'::text as mode, false as next_arrived
  union all select 'new_load','hold',true;
select private.gc_appoint_owner(fixture.id(1),'staff1@example.invalid','Verified synthetic account');
set local role service_role;
select fixture.denied('select public.gc_owner_day_v1()','42501','service principal cannot obtain private report');
do $$ declare box public.cargo_packed_cartons;
begin
 perform fixture.pack(61,1,7,801);
 select * into box from public.cargo_packed_cartons where item_id=fixture.id(61);
 perform public.gc_check_loading_v1(box.load_id,fixture.id(3),1,box.code,null);
 update public.cargo_loads set status='shipped',updated_by=fixture.id(3) where id=box.load_id;
 perform public.cargo_erbil_scan_v2(box.code,fixture.id(8),box.load_id,null,null);
 update public.cargo_loads set updated_by=fixture.id(8) where id=box.load_id;
end $$;
reset role;
insert into public.staff_activity_log(staff_id,action,details) values(fixture.id(3),'cargo.scan_review','sensitive');
insert into public.ledger_cash_entries values(fixture.id(800),'hawler','IQD',5100,fixture.today(),'in',fixture.id(4)),
   (fixture.id(802),'dubai','USD',13,fixture.today(),'out',fixture.id(4)),(fixture.id(803),null,'USD',40,fixture.today(),'in',null);
set local role anon;
select fixture.denied('select public.gc_owner_day_v1()','42501','no anon report');
set local role authenticated;
select fixture.login(2);
select fixture.denied('select public.gc_owner_day_v1()','gc_forbidden','other super admin excluded');
select fixture.denied('select private.gc_owner_day_v1()','gc_forbidden','inner routine also enforces appointment');
select fixture.login(1);
select fixture.denied('select public.gc_owner_day_v1()','gc_forbidden','pending appointment is not accepted');
select public.gc_owner_control('accept');
select fixture.login(1,'aal1');
select fixture.denied('select public.gc_owner_day_v1()','gc_verify_again','password alone does not suffice');
select fixture.login(1,'aal2',1000);
select fixture.denied('select public.gc_owner_day_v1()','gc_verify_again','expired second factor');
select fixture.login(1);
select fixture.check_ok(public.gc_owner_day_v1() @> '{"totals":{"labels":7,"loaded":1,"sent":1,"received":1,"reviews":1}}','physical counts and original waybills distinct');
select fixture.check_ok(public.gc_owner_day_v1()->'operations' @>
  '{"routes":[{"origin":"dubai","received":7,"sent":7,"arrived":7,"delivered":0},{"origin":"china","received":0}],
    "erbil":{"received":7,"delivered":0,"queue":{"review":2,"unsent":1,"held":1,"newer":1},"dispatch":{"sent":0,"moving":0,"returned":0}}}',
  'daily route totals count seven carrier parcels separately from their single physical carton');
select fixture.check_ok(public.gc_owner_day_v1() @> '{"staff":[{"name":"Fixture 3","loaded":1,"sent":1,"labels":7,"reviews":1},{"name":"Fixture 8","received":1,"sent":0}]}','worker attribution survives later edits');
select fixture.check_ok(public.gc_owner_day_v1() @> '{"unassigned":1,"cash":[{"currency":"IQD","receipts":5100},{"currency":"USD","branch":"dubai","out":13}]}','separate branches and currencies');
select fixture.check_ok(public.gc_owner_day_v1()::text not like '%sensitive%' and public.gc_owner_day_v1()::text not like '%@%' and public.gc_owner_day_v1()::text not like '%JTE%','summary excludes raw audit text, email and tracking codes');
reset role;
update auth.mfa_factors set status='unverified' where user_id=fixture.id(1);
set local role authenticated;
select fixture.denied('select public.gc_owner_day_v1()','gc_forbidden','withdrawn second factor blocks report');
reset role;
rollback;
