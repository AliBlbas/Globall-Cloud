-- FIB reports a refund asked for on a paid payment as REFUND_REQUESTED, before REFUNDED
-- (@first-iraqi-bank/sdk 1.5.0). It goes to staff review like the other refund codes, and it
-- never changes what was paid. The rest of the function is unchanged from
-- 20261218171214_verified_gateway_settlement.sql.
create or replace function public.gc_gateway_result(p_session uuid,p_provider text,p_payment text,p_via text,p_code text,
  p_amount numeric,p_currency text,p_event text,p_signed boolean)
returns public.payment_sessions language plpgsql security definer set search_path='' as $$
declare s public.payment_sessions; bill public.shipment_invoices; code text:=upper(btrim(p_code));
  state text:='pending'; review boolean:=false; event_key_value text; verified boolean:=false;
begin
  if not public.is_service_role_request() then raise exception 'gc_forbidden'; end if;
  if p_via is null or p_via not in ('status','reconcile','webhook','cancel') or code is null or code!~'^[A-Z0-9_-]{1,80}$'
    or p_payment is null or p_payment='' or p_provider is null or p_provider not in ('qicard','fib')
    or (p_via='webhook' and (p_event is null or p_event!~'^[0-9a-f]{64}$'
      or (p_provider='qicard' and p_signed is not true))) then raise exception 'gc_invalid'; end if;
  select * into s from public.payment_sessions where id=p_session for update;
  if not found or s.provider is distinct from p_provider or s.provider_payment_id is distinct from p_payment
    or s.currency is distinct from 'IQD' then raise exception 'gc_conflict'; end if;
  if (p_provider='qicard' and code='SUCCESS') or (p_provider='fib' and code='PAID') then
    state:='succeeded';
  elsif (p_provider='qicard' and code in ('FAILED','AUTHENTICATION_FAILED')) or (p_provider='fib' and code='DECLINED') then
    state:='failed';
  elsif code in ('CANCELLED','CANCELED') then state:='cancelled';
  elsif code in ('REFUNDED','REFUND_REQUESTED','PARTIALLY_REFUNDED','REVERSED','CHARGEBACK') then review:=true;
  elsif code='EXPIRED' or (s.expires_at is not null and s.expires_at<=now()) then state:='expired';
  end if;
  if p_via='cancel' and state<>'cancelled' then raise exception 'gc_invalid'; end if;
  verified:=p_amount is not distinct from s.amount and upper(btrim(p_currency)) is not distinct from s.currency;
  if not review and ((state='succeeded' and not verified) or
    (p_amount is not null and p_amount<>s.amount) or (p_currency is not null and upper(btrim(p_currency))<>s.currency))
    then raise exception 'gc_mismatch'; end if;
  if p_via='webhook' or review then
    event_key_value:=case when review then 'gc-review:'||s.id::text||':'||code else 'gc-event:'||p_event||':'||code end;
    insert into public.payment_webhook_events(provider,event_key,payment_session_id,signature_valid,provider_status,payload,processed_at,processing_error)
      values(p_provider,event_key_value,p_session,p_via='webhook' and p_provider='qicard' and p_signed is true,code,
        jsonb_build_object('source',p_via,'rechecked',true,'matched',verified),now(),case when review then 'review_refund' end)
      on conflict(provider,event_key) do nothing;
    if review then
      update public.payment_sessions set provider_status=code,last_checked_at=now() where id=p_session returning * into s;
      return s;
    end if;
    if not found then return s; end if;
  end if;
  if s.status='succeeded' or (s.status in ('cancelled','expired','failed') and state<>'succeeded') then return s; end if;
  if state='succeeded' then
    select * into bill from public.shipment_invoices where id=s.invoice_id for update;
    if not found or bill.status is null or bill.status not in ('issued','partially_paid','overdue') or
      bill.currency is distinct from s.currency or bill.shipment_id is distinct from s.shipment_id
      or bill.customer_user_id is distinct from s.customer_user_id or bill.paid_total is null or bill.paid_total<0
      or coalesce(bill.total,0)-bill.paid_total<s.amount
      or exists(select 1 from public.shipment_invoices i where i.shipment_id=bill.shipment_id and i.id<>bill.id and i.status not in ('void','draft'))
      then raise exception 'gc_conflict'; end if;
  end if;
  select * into s from public.settle_payment_session(p_session,state,p_payment,code,p_amount,p_currency,
    jsonb_build_object('source',p_via,'matched',verified));
  if state='succeeded' and not exists(select 1 from public.payment_transactions t where t.invoice_id=s.invoice_id
    and t.idempotency_key='payment-session:'||s.id::text and t.amount=s.amount and t.currency=s.currency
    and t.provider=s.provider and t.provider_reference=s.provider_payment_id and t.transaction_type='payment' and t.status='succeeded')
    then raise exception 'gc_conflict'; end if;
  return s;
end $$;
revoke all on function public.gc_gateway_result(uuid,text,text,text,text,numeric,text,text,boolean) from public,anon,authenticated;
grant execute on function public.gc_gateway_result(uuid,text,text,text,text,numeric,text,text,boolean) to service_role;
