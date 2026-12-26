-- Older forms have no request ID. Preserve their receipts and accounting rules.
-- Posting and linking the new request happen in one transaction, so a failure
-- cannot leave a drawer entry without a corresponding idempotency key.
set local lock_timeout = '3s';
alter table public.cargo_payments add column request_id uuid;
create unique index cargo_payments_request_once on public.cargo_payments (request_id)
 where request_id is not null;

create function public.cargo_record_payment_v2(
  p_request_id uuid, p_customer_key text, p_directory_customer_id uuid, p_gc_code text,
  p_customer_label text, p_load_id uuid, p_currency text, p_amount numeric, p_fx numeric,
  p_method text, p_note text, p_received_on date, p_actor uuid
)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  receipt public.cargo_payments;
  replayed boolean;
begin
  if p_request_id is null or p_actor is null or p_received_on is null then
    raise exception 'cargo_payment_request_required' using errcode = 'P0001';
  end if;

  -- Recheck after the first submission commits, including a concurrent retry.
  perform pg_advisory_xact_lock(hashtextextended('gc:payment:' || p_request_id::text, 0));
  select * into receipt from public.cargo_payments where request_id = p_request_id for share;
  replayed := found;
  if replayed then
    -- A key cannot move money to another account, record another sum, or
    -- revive a reversal. Labels can change without changing the account.
    if receipt.created_by is distinct from p_actor
       or receipt.customer_key is distinct from p_customer_key
       or receipt.directory_customer_id is distinct from p_directory_customer_id
       or receipt.load_id is distinct from p_load_id
       or receipt.amount is distinct from round(p_amount, 2)
       or receipt.currency is distinct from p_currency
       or receipt.fx_iqd_per_usd is distinct from (case when p_currency = 'IQD' then round(p_fx, 2) end)
       or receipt.method is distinct from coalesce(p_method, 'cash')
       or receipt.note is distinct from nullif(btrim(coalesce(p_note, '')), '')
       or receipt.received_on is distinct from p_received_on then
      raise exception 'cargo_payment_request_changed' using errcode = 'P0001';
    end if;
    if receipt.voided_at is not null then
      raise exception 'cargo_payment_already_voided' using errcode = 'P0001';
    end if;
  else
    -- Serialize two different receipts on the same balance before allocating
    -- them to the customer's oldest lines. Do not deduplicate by amount.
    perform pg_advisory_xact_lock(hashtextextended('gc:payment-account:' || p_customer_key, 0));
    select * into strict receipt from public.cargo_record_payment_v1(
      p_customer_key, p_directory_customer_id, p_gc_code, p_customer_label, p_load_id,
      p_currency, p_amount, p_fx, p_method, p_note, p_received_on, p_actor
    );
    update public.cargo_payments set request_id = p_request_id
     where id = receipt.id returning * into strict receipt;
  end if;
  return jsonb_build_object('id', receipt.id, 'request_id', receipt.request_id,
      'amount_usd', receipt.amount_usd, 'cash_source_ref', receipt.cash_source_ref, 'replayed', replayed);
end $$;

revoke all on function public.cargo_record_payment_v2(uuid,text,uuid,text,text,uuid,text,numeric,numeric,text,text,date,uuid)
 from public, anon, authenticated;
grant execute on function public.cargo_record_payment_v2(uuid,text,uuid,text,text,uuid,text,numeric,numeric,text,text,date,uuid)
 to service_role;
