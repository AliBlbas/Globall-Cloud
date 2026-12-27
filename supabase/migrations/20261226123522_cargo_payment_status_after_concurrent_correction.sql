-- Recompute only the existing per-line allocation. No receipt, ledger or
-- historical status is rewritten by this migration. Preserve the function ACL.
set local lock_timeout = '3s';

create or replace function public.cargo_recompute_payments(p_customer_key text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_left numeric;
  v_status text;
  r record;
begin
  if p_customer_key is null or not exists (select 1 from public.cargo_payments where customer_key = p_customer_key) then
    return;
  end if;
  for r in
    select i.id, coalesce(i.amount_usd, 0) as amount, i.payment_status
    from public.cargo_load_items i join public.cargo_loads l on l.id = i.load_id
    where i.customer_key = p_customer_key
    order by l.opened_at, i.created_at, i.id
    for update of i
  loop
    -- The first row in this customer's normal allocation order is now locked.
    -- Read the total once, in a separate statement after any wait, so a void
    -- and an incoming transfer cannot allocate from two outdated snapshots.
    if v_left is null then
      select coalesce(sum(amount_usd), 0) into v_left
        from public.cargo_payments where customer_key = p_customer_key and voided_at is null;
    end if;
    if r.amount <= 0 then
      v_status := 'unpaid';
    elsif v_left >= r.amount then
      v_status := 'paid';
      v_left := v_left - r.amount;
    elsif v_left > 0 then
      v_status := 'partial';
      v_left := 0;
    else
      v_status := 'unpaid';
    end if;
    if v_status is distinct from r.payment_status then
      update public.cargo_load_items set payment_status = v_status where id = r.id;
    end if;
  end loop;
end;
$$;
