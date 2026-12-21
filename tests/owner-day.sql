-- Shared disposable test database. No logins, names or figures are from the site.
\ir support/finance-fixture.sql
alter table public.cargo_parcels add column created_by uuid;
update public.cargo_parcels set created_at=now()-interval '2 days';
update public.cargo_parcels set created_at=now(),created_by=fixture.id(3) where item_id=fixture.id(61);
update public.staff set role='super_admin' where id=fixture.id(2);
create function private.is_super_admin() returns boolean language sql stable security definer as
  $$ select exists(select 1 from public.staff where id=auth.uid() and role='super_admin' and active and is_active) $$;
-- Model the two existing operations in the shared application. They retain
-- their existing authorization logic, subject, signatures and client grants.
create function public.super_admin_set_staff_role(subject uuid, newrole text, newbranch text)
returns jsonb language plpgsql security definer as $$
begin
  if not private.is_super_admin() then raise exception 'existing authority required'; end if;
  update public.staff set role=newrole,branch=coalesce(newbranch,branch),updated_at=clock_timestamp() where id=subject;
  return '{"updated":true}'::jsonb;
end $$;
create function public.super_admin_set_staff_status(subject uuid, enabled boolean)
returns jsonb language plpgsql security definer as $$
begin
  if not private.is_super_admin() then raise exception 'existing authority required'; end if;
  update public.staff set is_active=enabled,active=enabled,updated_at=clock_timestamp() where id=subject;
  return '{"updated":true}'::jsonb;
end $$;
revoke all on function public.super_admin_set_staff_role(uuid,text,text),public.super_admin_set_staff_status(uuid,boolean) from public;
grant execute on function public.super_admin_set_staff_role(uuid,text,text),public.super_admin_set_staff_status(uuid,boolean) to authenticated;
\ir ../supabase/migrations/20261219010339_owner_access_review.sql
\ir ../supabase/migrations/20261221012818_dispatch_verification.sql
\ir support/verified-departures.sql
\ir ../supabase/migrations/20261221012835_owner_daily_activity.sql
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(:'gc_private_access_ok'::boolean,'day grants survive a safe restore');
savepoint unsafe;
grant execute on function public.gc_owner_day_v1() to service_role;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'unsafe restore detected');
rollback to unsafe;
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
select fixture.check_ok(public.gc_owner_day_v1() @> '{"staff":[{"name":"Fixture 3","loaded":1,"sent":1,"labels":7,"reviews":1},{"name":"Fixture 8","received":1,"sent":0}]}','worker attribution survives later edits');
select fixture.check_ok(public.gc_owner_day_v1() @> '{"unassigned":1,"cash":[{"currency":"IQD","receipts":5100},{"currency":"USD","branch":"dubai","out":13}]}','separate branches and currencies');
select fixture.check_ok(public.gc_owner_day_v1()::text not like '%sensitive%' and public.gc_owner_day_v1()::text not like '%@%' and public.gc_owner_day_v1()::text not like '%JTE%','summary excludes raw audit text, email and tracking codes');
reset role;
update auth.mfa_factors set status='unverified' where user_id=fixture.id(1);
set local role authenticated;
select fixture.denied('select public.gc_owner_day_v1()','gc_forbidden','withdrawn second factor blocks report');
reset role;
rollback;
