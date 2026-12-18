-- A document comes from one read-only snapshot, independent of the limits on
-- recent portal activity. Nothing is uploaded, stored or published by this RPC.
create function public.gc_finance_document(p_actor uuid,p_customer uuid,p_kind text,p_id uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  owner_name text;
  owner_code text;
  finance_code text;
  payload jsonb;
begin
  if p_kind is null or p_kind not in ('invoice','receipt','cargo_receipt','statement')
     or (p_kind='statement') is distinct from (p_id is null) then
    raise exception 'gc_invalid';
  end if;
  select d.name,upper(btrim(coalesce(nullif(d.gc_code,''),d.code))) into owner_name,owner_code
  from public.customer_directory d
  where d.id=p_customer and d.auth_user_id=p_actor and d.is_active
    and not exists (select 1 from public.staff s where s.id=p_actor)
    and not exists (select 1 from public.customer_directory x where x.auth_user_id=p_actor and x.id<>p_customer);
  if not found then raise exception 'gc_forbidden'; end if;

  -- Legacy account movements have no foreign key. Never join by phone/name
  -- or reuse an ambiguous customer code, including an inactive second owner.
  if p_kind='statement' and owner_code ~ '^GC-[0-9]+$' and not exists (
    select 1 from public.customer_directory other where other.id<>p_customer
      and owner_code in (upper(btrim(other.gc_code)),upper(btrim(other.code)))
  ) then finance_code:=owner_code; end if;

  with solo as (
    select s.id::text as shipment_id
    from public.shipments s
    join public.gc_customer_targets t on t.item_id=s.id and t.source='shipment'
      and t.customer_id=p_customer and t.customer_user_id=p_actor
    where (s.customer_user_id is null or s.customer_user_id=p_actor)
      and (s.directory_customer_id is null or s.directory_customer_id=p_customer)
      and not exists(select 1 from public.shipment_customer_links m where m.shipment_id=s.id
        and m.customer_directory_id is distinct from p_customer)
      and not exists(select 1 from public.shipment_cargo_items a where a.shipment_id=s.id
        and a.customer_directory_id is distinct from p_customer)
  ), bills as (
    select i.id,i.invoice_number,i.receipt_no,i.status,i.currency,i.total,coalesce(i.paid_total,0) as paid,
      case when i.status='paid' then 0 else greatest(i.total-coalesce(i.paid_total,0),0) end as due,
      greatest(coalesce(i.paid_total,0)-i.total,0) as credit,
      coalesce(i.invoice_date,(coalesce(i.issued_at,i.created_at) at time zone 'Asia/Baghdad')::date) as day,
      (i.due_at at time zone 'Asia/Baghdad')::date as due_day
    from public.shipment_invoices i
    where i.status in ('issued','partially_paid','overdue','paid')
      and (i.customer_user_id=p_actor or (i.customer_user_id is null and i.shipment_id in (select shipment_id from solo)))
      and (p_kind='statement' or (p_kind='invoice' and i.id=p_id) or (p_kind='receipt' and
        i.id=(select t.invoice_id from public.payment_transactions t where t.id=p_id)))
  ), payments as (
    select t.id,b.invoice_number,t.transaction_type as kind,t.amount,t.currency,t.method,t.provider,
      (coalesce(t.paid_at,t.created_at) at time zone 'Asia/Baghdad')::date as day
    from public.payment_transactions t join bills b on b.id=t.invoice_id
    where t.status='succeeded' and
      (p_kind='statement' or (p_kind='receipt' and t.id=p_id and t.transaction_type='payment' and t.amount>0))
  ), cargo as (
    select c.id,c.received_on as day,c.currency,c.amount,c.amount_usd,c.fx_iqd_per_usd,c.method,l.load_code
    from public.cargo_payments c left join public.cargo_loads l on l.id=c.load_id
    where c.customer_key=p_customer::text and c.voided_at is null
      and (c.directory_customer_id is null or c.directory_customer_id=p_customer)
      and (p_kind='statement' or (p_kind='cargo_receipt' and c.id=p_id and c.amount>0))
  ), moves as (
    select f.type as kind,f.amount_usd as amount,'USD'::text as currency,f.reference::text,
      ((f.created_at at time zone 'UTC') at time zone 'Asia/Baghdad')::date as day
    from public.finance_transactions f where f.gc_code=finance_code
      and f.type in ('customer_charge','customer_payment','refund','adjustment')
    union all
    select l.entry_type,l.amount,l.currency,l.reference::text,(l.created_at at time zone 'Asia/Baghdad')::date
    from public.shipment_financial_ledger l where l.shipment_id in (select shipment_id from solo)
      and l.entry_type in ('charge','adjustment')
  ), totals as (
    select b.currency,sum(b.total) as total,sum(b.paid) as paid,sum(b.due) as due,sum(b.credit) as credit
    from bills b group by b.currency
  )
  select case p_kind
    when 'invoice' then (select to_jsonb(b)||jsonb_build_object(
      'bill_to_name',i.bill_to_name,'subtotal',i.subtotal,'previous_debt',i.previous_debt,'discount',i.discount,
      'additional_charges',i.additional_charges,'tax',i.tax,'lines',coalesce((
        select jsonb_agg(jsonb_build_object('description',v->>'description','quantity',v->>'quantity',
          'unit',v->>'unit','unit_price',v->>'unit_price','amount',v->>'amount') order by n)
        from jsonb_array_elements(case when jsonb_typeof(i.line_items)='array' then i.line_items else '[]'::jsonb end)
          with ordinality as lines(v,n) where jsonb_typeof(v)='object'
      ),'[]'::jsonb)) from bills b join public.shipment_invoices i on i.id=b.id)
    when 'receipt' then (select to_jsonb(p) from payments p)
    when 'cargo_receipt' then (select to_jsonb(c) from cargo c)
    when 'statement' then jsonb_build_object(
      'totals',coalesce((select jsonb_agg(t order by t.currency) from totals t),'[]'::jsonb),
      'invoices',coalesce((select jsonb_agg(b order by b.day desc,b.id) from bills b),'[]'::jsonb),
      'payments',coalesce((select jsonb_agg(p order by p.day desc,p.id) from payments p),'[]'::jsonb),
      'cargo', (select jsonb_build_object('total',c.billed_usd,'paid',c.paid_usd,'due',greatest(c.due_usd,0),
        'credit',greatest(-c.due_usd,0),'unpriced',c.unpriced_lines,'currency','USD')
        from public.cargo_customer_balances c where c.customer_key=p_customer::text
          and (c.directory_customer_id is null or c.directory_customer_id=p_customer)),
      'cargo_payments',coalesce((select jsonb_agg(c order by c.day desc,c.id) from cargo c),'[]'::jsonb),
      'moves',coalesce((select jsonb_agg(m order by m.day desc,m.kind,m.reference,m.currency,m.amount) from moves m),'[]'::jsonb)
    ) end into payload;
  if payload is null then raise exception 'gc_forbidden'; end if;
  return jsonb_build_object('type',p_kind,'customer',owner_name,'code',owner_code,'generated',statement_timestamp(),'record',payload);
end;
$$;
revoke all on function public.gc_finance_document(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.gc_finance_document(uuid,uuid,text,uuid) to service_role;
