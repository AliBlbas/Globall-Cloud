-- Worker HTTP timeouts and a missing foreign-key index (2026-12-11)
--
-- 1. pg_cron calls three Edge Function workers through pg_net, which stops waiting after 5 seconds by default.
--    payment-reconcile usually answers in about 3 seconds but sometimes needs 6–7, so pg_net logged those runs
--    as timeouts even though the function finished with 200. The worker calls now wait up to 30 seconds.
--    Only the timeout is added; the URL, headers, secret lookups and body of each job stay exactly as they are.
-- 2. public.ledger_cash_entries.recorded_by references a staff account but had no index (Supabase advisor 0001).

begin;

select cron.alter_job(
  c.jobid,
  command := regexp_replace(c.command, '\s*\)\s*;\s*$', E',\n      timeout_milliseconds := 30000\n    );')
)
from cron.job c
where c.jobname in ('globall-payment-reconcile', 'globall-fx-refresh-daily', 'globall-notification-dispatch-worker')
  and c.command not like '%timeout_milliseconds%';

create index if not exists ledger_cash_entries_recorded_by_idx
  on public.ledger_cash_entries (recorded_by);

commit;
