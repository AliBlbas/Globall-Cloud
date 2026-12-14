// Emit a transaction for an isolated PostgreSQL test database with Supabase roles.
// Run on staging with ON_ERROR_STOP enabled. No customer records or real payments.
// Reuse the actual invoker functions and the patch, in an uncommitted test schema.
import { readFileSync, readdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
const migrations = new URL('../../supabase/migrations/', import.meta.url)
const read = (name) => readFileSync(new URL(name, migrations), 'utf8')
const src = read('20261212122709_cargo_scan_delivery_payments.sql')
const patch = read(readdirSync(migrations).find(n => n.endsWith('_cargo_cash_ledger_insert.sql')))
const postflight = readFileSync(new URL('./cargo-cash-access.sql', import.meta.url), 'utf8')
function section(from, to) {
  const a = src.indexOf(from), b = src.indexOf(to, a + 1)
  assert(a >= 0 && b > a, 'Missing SQL section ' + from)
  return src.slice(a, b)
}
const ddl = section('create table if not exists public.cargo_payments', '-- Weighing or pricing')
  + section('create or replace function public.cargo_record_payment_v1', 'revoke all on function')
  + src.split('\n').filter(s => /^(grant execute|revoke all) on function public\.cargo_(record_payment_v1|void_payment_v1|recompute_payments)\(/.test(s)).join('\n')
const fixture = `
begin;
set local lock_timeout = '2s';
create schema gc_cash_test;
grant usage on schema gc_cash_test to service_role;
create table public.staff(id uuid primary key);
create table public.customer_directory(id uuid primary key);
create table public.cargo_loads(id uuid primary key, opened_at timestamptz default now());
create table public.cargo_load_items(
  id uuid primary key default gen_random_uuid(), load_id uuid references public.cargo_loads,
  customer_key text, amount_usd numeric, payment_status text default 'unpaid', created_at timestamptz default now()
);
create table public.ledger_cash_entries (
  id uuid primary key default gen_random_uuid(), currency text not null, direction text not null,
  amount numeric(16,2) not null check (amount > 0), kind text, entry_date date not null,
  balance_after numeric(16,2), note text, source text not null, source_ref text not null unique,
  created_at timestamptz not null default now(), branch text check (branch = 'hawler'),
  fx_rate_to_usd numeric(20,10) not null check (fx_rate_to_usd > 0), recorded_by uuid not null references public.staff
);
alter table public.ledger_cash_entries enable row level security;
revoke all on public.ledger_cash_entries from public, anon, authenticated, service_role;
grant truncate on public.ledger_cash_entries to service_role;
grant select on public.ledger_cash_entries, public.cargo_loads, public.cargo_load_items to service_role;
grant update (payment_status) on public.cargo_load_items to service_role;
insert into public.staff values ('00000000-0000-4000-8000-000000000001');
insert into public.cargo_loads(id) values ('00000000-0000-4000-8000-000000000002');
insert into public.cargo_load_items(load_id,customer_key,amount_usd) values ('00000000-0000-4000-8000-000000000002','synthetic',12);
${ddl}
set local role service_role;
do $case$
begin
  begin
    perform public.cargo_record_payment_v1('synthetic',null,null,'test',null,'USD',7,null,'cash',null,current_date,'00000000-0000-4000-8000-000000000001');
    raise exception 'expected permission failure before grant';
  exception when insufficient_privilege then
    if sqlerrm not like '%ledger_cash_entries%' then raise; end if;
  end;
  if exists (select 1 from public.cargo_payments) then raise exception 'failed payment persisted'; end if;
end;
$case$;
reset role;
${patch}
do $case$
declare ok record;
begin
  select * into ok from (${postflight.trim().replace(/;$/, '')}) checks;
  if not (ok.can_post and ok.service_writes_limited and ok.rpc_server_only and ok.ledger_rls and ok.no_anonymous_insert)
    then raise exception 'access check failed'; end if;
end;
$case$;
set local role service_role;
do $case$
declare
  actor uuid := '00000000-0000-4000-8000-000000000001';
  usd public.cargo_payments;
  iqd public.cargo_payments;
  transfer public.cargo_payments;
begin
  usd := public.cargo_record_payment_v1('synthetic',null,null,'test',null,'USD',7,null,'cash',null,current_date,actor);
  if (select payment_status from public.cargo_load_items) is distinct from 'partial'
    or not exists (select 1 from public.ledger_cash_entries where source_ref=usd.cash_source_ref and direction='in'
      and currency='USD' and amount=7 and fx_rate_to_usd=1 and recorded_by=actor)
    then raise exception 'USD cash or partial balance mismatch'; end if;
  iqd := public.cargo_record_payment_v1('synthetic',null,null,'test',null,'IQD',8400,1680,'cash',null,current_date,actor);
  if iqd.amount_usd <> 5 or (select payment_status from public.cargo_load_items) is distinct from 'paid'
    or not exists (select 1 from public.ledger_cash_entries where source_ref=iqd.cash_source_ref and currency='IQD'
      and direction='in' and amount=8400 and fx_rate_to_usd=round(1.0/1680,10) and recorded_by=actor)
    then raise exception 'IQD cash or paid balance mismatch'; end if;
  perform public.cargo_void_payment_v1(iqd.id,actor,'test reversal');
  if (select payment_status from public.cargo_load_items) is distinct from 'partial'
    or not exists (select 1 from public.ledger_cash_entries where source_ref=iqd.cash_source_ref||'-void'
      and direction='out' and currency='IQD' and amount=8400 and recorded_by=actor)
    then raise exception 'cash reversal mismatch'; end if;
  begin
    perform public.cargo_void_payment_v1(iqd.id,actor,'repeat');
    raise exception 'duplicate reversal accepted';
  exception when raise_exception then
    if sqlerrm <> 'cargo_payment_already_voided' then raise; end if;
  end;
  transfer := public.cargo_record_payment_v1('synthetic',null,null,'test',null,'USD',5,null,'transfer',null,current_date,actor);
  if transfer.cash_source_ref is not null or (select count(*) from public.ledger_cash_entries) <> 3
    or (select payment_status from public.cargo_load_items) is distinct from 'paid'
    then raise exception 'noncash posted to cash ledger or balance mismatch'; end if;
end;
$case$;
reset role;
select 'cargo cash checks passed' as result;
rollback;
`
process.stdout.write(fixture.replaceAll('public.', 'gc_cash_test.'))
