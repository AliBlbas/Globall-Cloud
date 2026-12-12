-- What each cargo customer was billed, has paid and still owes, in one row
-- per customer (customer_key: the directory id, or the upper-cased name of a
-- walk-in sender). Read by the cargo-loads Edge Function for the debts list,
-- the customer account and the dashboard; service-role only.
--   billed_usd    weighed and priced lines (lines still without a weight or
--                 price are counted in unpriced_lines, not billed)
--   due_usd       billed minus the payments recorded through cargo_payments;
--                 a customer with no recorded payment owes the lines staff did
--                 not mark paid (statuses set before payments were recorded).

begin;

create or replace view public.cargo_customer_balances
with (security_invoker = true) as
with l as (
  select
    i.customer_key,
    (array_agg(i.directory_customer_id) filter (where i.directory_customer_id is not null))[1] as directory_customer_id,
    (array_agg(i.gc_code order by i.created_at desc) filter (where i.gc_code is not null))[1] as gc_code,
    (array_agg(i.customer_label order by i.created_at desc))[1] as customer_label,
    count(*)::integer as lines,
    count(*) filter (where i.amount_usd is null)::integer as unpriced_lines,
    coalesce(sum(i.amount_usd), 0)::numeric(14, 2) as billed_usd,
    coalesce(sum(i.amount_usd) filter (where i.payment_status = 'paid'), 0)::numeric(14, 2) as marked_paid_usd,
    min(i.created_at) filter (where i.payment_status <> 'paid' and coalesce(i.amount_usd, 0) > 0) as oldest_unpaid_at
  from public.cargo_load_items i
  group by i.customer_key
), p as (
  select
    customer_key,
    coalesce(sum(amount_usd) filter (where voided_at is null), 0)::numeric(14, 2) as paid_usd,
    count(*) filter (where voided_at is null)::integer as payments,
    max(received_on) filter (where voided_at is null) as last_payment_on
  from public.cargo_payments
  group by customer_key
)
select
  l.customer_key, l.directory_customer_id, l.gc_code, l.customer_label, l.lines, l.unpriced_lines,
  l.billed_usd, coalesce(p.paid_usd, 0)::numeric(14, 2) as paid_usd, coalesce(p.payments, 0) as payments,
  p.last_payment_on, l.oldest_unpaid_at,
  (case when p.customer_key is null then l.billed_usd - l.marked_paid_usd
        else l.billed_usd - p.paid_usd end)::numeric(14, 2) as due_usd
from l left join p on p.customer_key = l.customer_key;

revoke all on public.cargo_customer_balances from public, anon, authenticated;
grant select on public.cargo_customer_balances to service_role;

comment on view public.cargo_customer_balances is
  'Per cargo customer: billed, paid (recorded payments) and due in USD. Service-role only.';

commit;
