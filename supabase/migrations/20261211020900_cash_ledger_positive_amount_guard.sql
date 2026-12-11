-- Prevent zero or negative amounts in branch cash entries.
-- Existing production rows were audited first: none are zero or negative.

begin;

do $migration$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.ledger_cash_entries'::regclass
      and conname = 'ledger_cash_entries_amount_positive_check'
  ) then
    alter table public.ledger_cash_entries
      add constraint ledger_cash_entries_amount_positive_check
      check (amount > 0);
  end if;
end
$migration$;

comment on constraint ledger_cash_entries_amount_positive_check
on public.ledger_cash_entries
is 'Every cashbook movement must have a strictly positive amount; direction carries the sign.';

commit;
