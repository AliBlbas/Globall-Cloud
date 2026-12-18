-- The checkout, reconciliation and callback functions can read payment
-- sessions, but must not receive general UPDATE rights on finance records.
-- Accept the current and legacy PostgREST claim formats in these routines.
create or replace function public.is_service_role_request()
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role',
    nullif(current_setting('request.jwt.claim.role',true),''),'')='service_role'
$$;

-- The legacy shopping trigger marked an order as paid on any successful
-- partial payment. Match the actual invoice balance after ledger settlement.
create or replace function public.sync_shopping_payment_session()
returns trigger language plpgsql set search_path='' as $$
declare v_order_id uuid; fully_paid boolean;
begin
  select so.id,si.status='paid' and si.paid_total>=si.total into v_order_id,fully_paid
  from public.shipment_invoices si join public.shopping_orders so on so.shipment_id=si.shipment_id
  where si.id=new.invoice_id order by so.created_at desc,so.id limit 1;
  if v_order_id is not null then
    update public.shopping_orders
      set payment_session_id=new.id,
          status=case when new.status='succeeded' and fully_paid and status='pending_payment' then 'paid' else status end,
          updated_at=now() where id=v_order_id;
  end if;
  return new;
end $$;

create function public.gc_checkout_begin(p_actor uuid,p_invoice uuid,p_provider text,p_amount numeric,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  bill public.shipment_invoices; row_data public.payment_sessions; finance boolean;
begin
  if not public.is_service_role_request() or p_actor is null then raise exception 'gc_forbidden'; end if;
  if p_invoice is null or p_provider is null or p_provider not in ('qicard','fib')
    or p_amount is null or p_amount<=0 or p_amount>=1000000000000 or p_amount<>round(p_amount,2)
    or p_key is null or p_key!~'^[A-Za-z0-9._:-]{8,180}$' then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:checkout:'||p_provider||p_key,0));
  select * into bill from public.shipment_invoices where id=p_invoice for update;
  if not found then raise exception 'gc_forbidden'; end if;
  select exists(select 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin','accountant')) into finance;
  if not finance and (bill.customer_user_id is distinct from p_actor or
    exists(select 1 from public.staff where id=p_actor) or
    not exists(select 1 from public.customer_directory where auth_user_id=p_actor and is_active))
    then raise exception 'gc_forbidden'; end if;
  select * into row_data from public.payment_sessions where provider=p_provider and idempotency_key=p_key;
  if found then
    if row_data.created_by is distinct from p_actor or row_data.invoice_id<>p_invoice or
      row_data.customer_user_id is distinct from bill.customer_user_id or row_data.amount<>p_amount or row_data.currency<>'IQD'
      then raise exception 'gc_conflict'; end if;
    return jsonb_build_object('session',to_jsonb(row_data),'fresh',false);
  end if;
  if bill.status is null or bill.status not in ('issued','partially_paid','overdue') or bill.total is null
    or bill.currency is distinct from 'IQD' or bill.paid_total is null or bill.paid_total<0 or p_amount>bill.total-bill.paid_total
    or not exists(select 1 from public.shipments where id=bill.shipment_id::uuid)
    or exists(select 1 from public.shipment_invoices i where i.shipment_id=bill.shipment_id and i.id<>bill.id and i.status not in ('void','draft'))
    then raise exception 'gc_invalid'; end if;
  -- Two tabs with different request keys must not open a second provider
  -- checkout against the same unpaid balance.
  select * into row_data from public.payment_sessions where invoice_id=p_invoice and
    (status='pending' or
      (status='created' and created_at>now()-interval '10 minutes'))
    order by created_at desc,id limit 1;
  if found then
    if row_data.created_by=p_actor and row_data.customer_user_id is not distinct from bill.customer_user_id
        and row_data.amount=p_amount and row_data.provider=p_provider and row_data.currency='IQD'
      then return jsonb_build_object('session',to_jsonb(row_data),'fresh',false); end if;
    raise exception 'gc_pending_checkout';
  end if;
  select * into row_data from public.create_payment_session(p_actor,p_invoice,p_provider,p_amount,'IQD',p_key,'{}');
  if row_data.invoice_id is distinct from p_invoice or row_data.created_by is distinct from p_actor
    or row_data.provider is distinct from p_provider or row_data.amount is distinct from p_amount or row_data.status<>'created'
    then raise exception 'gc_conflict'; end if;
  return jsonb_build_object('session',to_jsonb(row_data),'fresh',true);
end $$;

create function public.gc_checkout_attach(p_actor uuid,p_session uuid,p_provider text,p_payment text,p_request text,p_status text,
  p_link text,p_qr text,p_code text,p_until timestamptz,p_failed boolean)
returns public.payment_sessions language plpgsql security definer set search_path='' as $$
declare s public.payment_sessions;
begin
  if not public.is_service_role_request() or p_actor is null then raise exception 'gc_forbidden'; end if;
  select * into s from public.payment_sessions where id=p_session for update;
  if not found or s.created_by is distinct from p_actor or s.provider is distinct from p_provider then raise exception 'gc_forbidden'; end if;
  if s.status<>'created' or s.provider_payment_id is not null then raise exception 'gc_conflict'; end if;
  if p_failed is true then
    update public.payment_sessions set status='failed',failure_reason='provider_unavailable',completed_at=now(),updated_at=now()
      where id=p_session returning * into s;
    return s;
  end if;
  if p_failed is null or p_payment is null or p_payment!~'^[A-Za-z0-9._:-]{1,180}$'
    or (p_provider='qicard' and p_request is distinct from s.id::text) or length(p_request)>180 or length(p_status)>80
    or length(p_link)>4096 or length(p_code)>128 or length(p_qr)>300000
    or coalesce(nullif(p_link,''),nullif(p_qr,''),nullif(p_code,'')) is null
    or (p_link is not null and p_link!~'^https://') then raise exception 'gc_invalid'; end if;
  update public.payment_sessions set status='pending',provider_request_id=p_request,provider_payment_id=p_payment,
    provider_status=p_status,checkout_url=p_link,qr_code=p_qr,readable_code=p_code,expires_at=p_until,updated_at=now()
    where id=p_session returning * into s;
  return s;
end $$;

-- Provider results must match the stored session, invoice, amount and currency.
-- A callback alone never settles a payment. A verified refund is a review
-- event, not permission to issue a second refund or edit an existing receipt.
create function public.gc_gateway_result(p_session uuid,p_provider text,p_payment text,p_via text,p_code text,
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
  elsif code in ('REFUNDED','PARTIALLY_REFUNDED','REVERSED','CHARGEBACK') then review:=true;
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
revoke all on function public.gc_checkout_begin(uuid,uuid,text,numeric,text),
  public.gc_checkout_attach(uuid,uuid,text,text,text,text,text,text,text,timestamptz,boolean),
  public.gc_gateway_result(uuid,text,text,text,text,numeric,text,text,boolean)
from public,anon,authenticated;
grant execute on function public.gc_checkout_begin(uuid,uuid,text,numeric,text),
  public.gc_checkout_attach(uuid,uuid,text,text,text,text,text,text,text,timestamptz,boolean),
  public.gc_gateway_result(uuid,text,text,text,text,numeric,text,text,boolean) to service_role;
