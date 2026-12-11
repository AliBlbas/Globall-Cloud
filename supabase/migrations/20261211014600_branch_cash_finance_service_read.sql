-- Read-only service runtime access for Finance Control.
-- These tables remain inaccessible to anon/authenticated except through their RLS policies.
-- The service role is used only after the Edge Function validates a real JWT and Finance role.

begin;

grant select on table
  public.ledger_cash_entries,
  public.ledger_loans,
  public.ledger_transfers
to service_role;

commit;
