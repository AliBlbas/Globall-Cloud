-- Enforce auditable, FX-complete branch cash entries at the database boundary.
-- Historical/unassigned rows are intentionally exempt pending reconciliation.

begin;

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.ledger_cash_entries'::regclass
      and conname='ledger_cash_entries_branch_audit_snapshot_check'
  ) then
    alter table public.ledger_cash_entries
      add constraint ledger_cash_entries_branch_audit_snapshot_check
      check (
        branch is null
        or (
          entry_date is not null
          and recorded_by is not null
          and source_ref is not null
          and (
            (currency = 'USD' and fx_rate_to_usd = 1)
            or (currency in ('IQD','AED') and fx_rate_to_usd is not null)
          )
        )
      );
  end if;
end
$migration$;

drop policy if exists ledger_cash_entries_recorded_by_self
  on public.ledger_cash_entries;

create policy ledger_cash_entries_recorded_by_self
  on public.ledger_cash_entries
  as restrictive
  for insert
  to authenticated
  with check (recorded_by = (select auth.uid()));

comment on constraint ledger_cash_entries_branch_audit_snapshot_check
on public.ledger_cash_entries
is 'Every branch-assigned entry must carry a date, recording staff ID, unique source reference and a valid FX snapshot.';
comment on policy ledger_cash_entries_recorded_by_self
on public.ledger_cash_entries
is 'Authenticated Finance inserts must record the current authenticated staff member, not an arbitrary staff ID.';

commit;
