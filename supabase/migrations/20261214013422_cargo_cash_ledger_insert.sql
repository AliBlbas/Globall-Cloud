-- The two invoker RPCs in cargo_scan_delivery_payments post cash receipts
-- and compensating entries as service_role. Give them only the columns
-- they supply. Leave id, created_at and balance_after to the ledger.
-- No changes to client roles, row policies, existing entries or RPCs.
-- The runtime has no reason to empty a financial ledger.
revoke truncate on table public.ledger_cash_entries from service_role;
grant insert (
  branch, currency, direction, amount, fx_rate_to_usd, kind, entry_date,
  note, recorded_by, source, source_ref
) on table public.ledger_cash_entries to service_role;
