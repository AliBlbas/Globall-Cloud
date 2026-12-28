-- One MVCC snapshot and one row on the wire. The canonical view owns
-- customers with cargo, including their unallocated payments. Count an
-- advance separately only until its first cargo row exists. Do not net one
-- customer's credit against a different customer's debt.
create view public.gc_cargo_account_totals_v1 with (security_invoker=true) as
with balances as materialized (
  select customer_key,billed_usd,paid_usd,due_usd,unpriced_lines
  from public.cargo_customer_balances
), advances as (
  select p.customer_key, p.amount_usd, p.directory_customer_id,
    p.gc_code, p.customer_label,
    p.customer_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' as is_id
  from public.cargo_payments p
  where p.load_id is null and p.voided_at is null
    and not exists(select 1 from balances b where b.customer_key=p.customer_key)
), entries as (
  select billed_usd, paid_usd, due_usd, unpriced_lines,
    billed_usd>=0 and paid_usd>=0 and due_usd is not null and unpriced_lines>=0 as valid
  from balances
  union all
  select 0,amount_usd,-amount_usd,0,
    amount_usd>=0 and btrim(customer_key)<>'' and
    case when directory_customer_id is not null then is_id and customer_key=directory_customer_id::text
      else not is_id and coalesce(gc_code,'')='' and customer_key=upper(btrim(customer_label))
    end
  from advances
)
select coalesce(sum(billed_usd),0) as billed_usd,
       coalesce(sum(paid_usd),0) as paid_usd,
       coalesce(sum(due_usd) filter(where due_usd>0),0) as due_usd,
       coalesce(sum(-due_usd) filter(where due_usd<0),0) as credit_usd,
       count(*) filter(where due_usd>0) as debtors,
       coalesce(sum(unpriced_lines),0) as unpriced_lines,
       count(*) filter(where valid is not true)=0 as complete
from entries;
revoke all on public.gc_cargo_account_totals_v1 from public,anon,authenticated,service_role;
grant select on public.gc_cargo_account_totals_v1 to service_role;
