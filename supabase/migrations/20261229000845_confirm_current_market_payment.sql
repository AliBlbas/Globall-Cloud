-- Check a suggested market conversion under the same lock as the subscription.
-- A committed request is always delegated to v2, even after a rate change.
-- v2 verifies the original actor, customer, amount, rate and allocation on retries.
create or replace function public.gc_record_market_payment(
  p_rate_id uuid, p_request_id uuid, p_customer_key text, p_directory_customer_id uuid,
  p_gc_code text, p_customer_label text, p_load_id uuid, p_currency text, p_amount numeric,
  p_fx numeric, p_method text, p_note text, p_received_on date, p_actor uuid
) returns jsonb language plpgsql security invoker set search_path = ''
as $$
begin
  if p_request_id is null or p_currency is distinct from 'IQD' or p_rate_id is null or p_fx is null then
    raise exception 'cargo_invalid_market_payment' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:payment:' || p_request_id::text, 0));
  if not exists(select 1 from public.cargo_payments where request_id=p_request_id) then
    perform pg_advisory_xact_lock_shared(hashtextextended('globall:USD/IQD', 0));
    if not exists(select 1 from public.exchange_rates
      where id=p_rate_id and base_currency='USD' and quote_currency='IQD'
        and is_active and rate=p_fx and usd_to_iqd=p_fx) then
      raise exception 'cargo_market_rate_changed' using errcode = 'P0001';
    end if;
  end if;
  return public.cargo_record_payment_v2(p_request_id,p_customer_key,p_directory_customer_id,
    p_gc_code,p_customer_label,p_load_id,p_currency,p_amount,p_fx,p_method,p_note,p_received_on,p_actor);
end $$;

revoke all on function public.gc_record_market_payment(uuid,uuid,text,uuid,text,text,uuid,text,numeric,numeric,text,text,date,uuid)
  from public, anon, authenticated;
grant execute on function public.gc_record_market_payment(uuid,uuid,text,uuid,text,text,uuid,text,numeric,numeric,text,text,date,uuid)
  to service_role;
