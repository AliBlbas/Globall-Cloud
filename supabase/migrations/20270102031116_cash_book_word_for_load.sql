-- The cash book called a load by a second word. Staff and customers say بار, so a payment for a load and its reversal
-- now say it too. Only that word changes in the two functions; entries that are already in the book stay as they are.
create or replace function public.cargo_record_payment_v1(
  p_customer_key text, p_directory_customer_id uuid, p_gc_code text, p_customer_label text, p_load_id uuid,
  p_currency text, p_amount numeric, p_fx numeric, p_method text, p_note text, p_received_on date, p_actor uuid
)
returns public.cargo_payments
language plpgsql
set search_path = ''
as $$
declare
  v_payment public.cargo_payments;
  v_usd numeric;
  v_ref text;
begin
  if p_currency = 'IQD' then
    if p_fx is null or p_fx <= 0 then raise exception 'cargo_payment_rate_required' using errcode = 'P0001'; end if;
    v_usd := round(p_amount / p_fx, 2);
  else
    v_usd := round(p_amount, 2);
  end if;
  if v_usd <= 0 then raise exception 'cargo_payment_too_small' using errcode = 'P0001'; end if;
  insert into public.cargo_payments (
    customer_key, directory_customer_id, gc_code, customer_label, load_id, currency, amount,
    fx_iqd_per_usd, amount_usd, method, note, received_on, created_by
  ) values (
    p_customer_key, p_directory_customer_id, p_gc_code, btrim(p_customer_label), p_load_id, p_currency, round(p_amount, 2),
    case when p_currency = 'IQD' then p_fx else null end, v_usd, coalesce(p_method, 'cash'), nullif(btrim(coalesce(p_note, '')), ''),
    coalesce(p_received_on, current_date), p_actor
  ) returning * into v_payment;

  if v_payment.method = 'cash' then
    v_ref := 'cargo-pay-' || v_payment.id::text;
    insert into public.ledger_cash_entries (
      branch, currency, direction, amount, fx_rate_to_usd, kind, entry_date, note, recorded_by, source, source_ref
    ) values (
      'hawler', v_payment.currency, 'in', v_payment.amount,
      case when v_payment.currency = 'USD' then 1 else round(1 / v_payment.fx_iqd_per_usd, 10) end,
      'cargo_payment', v_payment.received_on,
      left(concat_ws(' · ', 'بار', coalesce(v_payment.gc_code, v_payment.customer_label), v_payment.note), 500),
      p_actor, 'cargo-loads', v_ref
    );
    update public.cargo_payments set cash_source_ref = v_ref where id = v_payment.id returning * into v_payment;
  end if;

  perform public.cargo_recompute_payments(p_customer_key);
  return v_payment;
end;
$$;

create or replace function public.cargo_void_payment_v1(p_payment_id uuid, p_actor uuid, p_reason text)
returns public.cargo_payments
language plpgsql
set search_path = ''
as $$
declare
  v_payment public.cargo_payments;
begin
  select * into v_payment from public.cargo_payments where id = p_payment_id for update;
  if v_payment.id is null then raise exception 'cargo_payment_not_found' using errcode = 'P0002'; end if;
  if v_payment.voided_at is not null then raise exception 'cargo_payment_already_voided' using errcode = 'P0001'; end if;
  update public.cargo_payments
    set voided_at = now(), voided_by = p_actor, void_reason = btrim(p_reason)
    where id = p_payment_id returning * into v_payment;
  if v_payment.cash_source_ref is not null then
    insert into public.ledger_cash_entries (
      branch, currency, direction, amount, fx_rate_to_usd, kind, entry_date, note, recorded_by, source, source_ref
    ) values (
      'hawler', v_payment.currency, 'out', v_payment.amount,
      case when v_payment.currency = 'USD' then 1 else round(1 / v_payment.fx_iqd_per_usd, 10) end,
      'cargo_payment_void', current_date,
      left(concat_ws(' · ', 'هەڵوەشاندنەوەی پارەی بار', coalesce(v_payment.gc_code, v_payment.customer_label), v_payment.void_reason), 500),
      p_actor, 'cargo-loads', v_payment.cash_source_ref || '-void'
    );
  end if;
  perform public.cargo_recompute_payments(v_payment.customer_key);
  return v_payment;
end;
$$;
