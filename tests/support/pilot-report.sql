-- Keep the real logistics tables. The disposable pilot has no cash or role-management
-- data. Owner authentication, MFA expiry and revocation are exercised in owner-day.sql.
reset role;
alter table public.staff_activity_log add created_at timestamptz default now();
create table public.ledger_cash_entries(branch text,entry_date date);
create view public.gc_due_reminders as select 0::int as accounts;
create function public.gc_cash_snapshot(date) returns table(branch text,currency text,receipts int,
  disbursements int,expected int,difference int,stale boolean,counted int)
  language sql as $$ select null::text,null::text,0,0,0,0,false,0 where false $$;
\ir owner-fixture.sql
select private.gc_appoint_owner(fixture.id(1),'staff1@example.invalid','Verified synthetic account');
\ir ../../supabase/migrations/20261221012835_owner_daily_activity.sql
\ir ../../supabase/migrations/20261221094208_owner_branch_day.sql
-- Move unrelated fixture labels outside the pilot day.
update public.cargo_parcels set created_at=now()-interval '2 days' where load_id not in (fixture.id(201),fixture.id(202));
set local role authenticated;
select fixture.login(1);
select public.gc_owner_control('accept');
select fixture.check_ok(public.gc_owner_day_v1()->'operations' @> '{
  "routes":[{"origin":"dubai","received":70,"sent":70,"arrived":70,"delivered":70},
    {"origin":"china","received":30,"sent":30,"arrived":30,"delivered":30}],
  "erbil":{"received":100,"delivered":100,"dispatch":{"sent":5,"moving":0,"returned":0},
    "queue":{"review":0,"held":0,"unsent":0,"newer":0}}}',
  'owner report reconciles 70 from Dubai and 30 from China, five local waybills and 100 final parcel receipts');
select fixture.check_ok(public.gc_owner_day_v1()->'totals' @> '{"labels":100,"loaded":40,"received":40,"sent":2,"delivered":20}',
  'ten packed cartons and thirty loose units stay distinct from the parcel totals');
