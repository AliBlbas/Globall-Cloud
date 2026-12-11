-- Add explicit branch/currency context to the existing cash ledger.
-- Existing rows remain unassigned (branch IS NULL) until reconciled against the workbook.
-- No cash, debt, shipment, invoice, or payment rows are modified by this migration.

begin;

alter table public.ledger_cash_entries
  add column if not exists branch text,
  add column if not exists fx_rate_to_usd numeric(20,10),
  add column if not exists recorded_by uuid references public.staff(id) on delete set null;

alter table public.ledger_cash_entries
  drop constraint if exists ledger_cash_entries_currency_check;

alter table public.ledger_cash_entries
  add constraint ledger_cash_entries_currency_check
    check (currency = any (array['IQD'::text, 'USD'::text, 'AED'::text])),
  add constraint ledger_cash_entries_branch_check
    check (branch is null or branch = any (array['hawler'::text, 'dubai'::text])),
  add constraint ledger_cash_entries_branch_currency_check
    check (
      branch is null
      or (branch = 'hawler' and currency in ('IQD','USD'))
      or (branch = 'dubai' and currency in ('AED','USD'))
    ),
  add constraint ledger_cash_entries_fx_rate_to_usd_check
    check (fx_rate_to_usd is null or fx_rate_to_usd > 0);

create index if not exists ledger_cash_entries_branch_currency_date_idx
  on public.ledger_cash_entries (branch, currency, entry_date desc, created_at desc);

alter table public.ledger_transfers
  add column if not exists from_branch text,
  add column if not exists to_branch text;

alter table public.ledger_transfers
  add constraint ledger_transfers_from_branch_check
    check (from_branch is null or from_branch = any (array['hawler'::text, 'dubai'::text])),
  add constraint ledger_transfers_to_branch_check
    check (to_branch is null or to_branch = any (array['hawler'::text, 'dubai'::text])),
  add constraint ledger_transfers_distinct_branches_check
    check (from_branch is null or to_branch is null or from_branch <> to_branch);

create index if not exists ledger_transfers_branch_date_idx
  on public.ledger_transfers (from_branch, to_branch, entry_date desc);

create or replace view public.finance_branch_cash_balances
with (security_invoker = true)
as
select
  branch,
  currency,
  sum(
    case direction
      when 'opening' then amount
      when 'in' then amount
      when 'out' then -amount
      else 0
    end
  )::numeric(20,2) as balance,
  count(*)::bigint as entry_count,
  max(coalesce(entry_date, created_at::date)) as last_entry_date
from public.ledger_cash_entries
where branch is not null
group by branch, currency;

revoke all on public.finance_branch_cash_balances from anon;
grant select on public.finance_branch_cash_balances to authenticated, service_role;

comment on column public.ledger_cash_entries.branch is
  'Branch that owns this cash entry: hawler or dubai. NULL is legacy/unreconciled and must not be assigned automatically.';
comment on column public.ledger_cash_entries.fx_rate_to_usd is
  'Historical conversion snapshot: USD value of one unit of this row currency. NULL means no verified conversion snapshot.';
comment on column public.ledger_cash_entries.recorded_by is
  'Staff member who recorded this cash entry.';
comment on column public.ledger_transfers.from_branch is
  'Origin cash branch for the transfer; NULL means legacy/unreconciled.';
comment on column public.ledger_transfers.to_branch is
  'Destination cash branch for the transfer; NULL means legacy/unreconciled.';

commit;
