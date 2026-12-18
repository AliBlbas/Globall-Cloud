-- Append-only count sheets. Cash postings, including backdated corrections,
-- remain independent. A later change to the ledger marks a count stale.
create table public.gc_cash_counts(
  id uuid primary key,
  business_day date not null,
  branch text not null,
  currency text not null,
  counted numeric(20,2) not null check (counted>=0),
  expected numeric(20,2) not null,
  difference numeric(20,2) generated always as (counted-expected) stored,
  ledger_version text not null,
  revision integer not null check (revision>0),
  note text check (length(note)<=400),
  staff_id uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  check ((branch='hawler' and currency in ('USD','IQD')) or (branch='dubai' and currency in ('USD','AED'))),
  check (currency<>'IQD' or counted=trunc(counted)),
  check (counted=expected or nullif(btrim(note),'') is not null),
  unique(branch,currency,business_day,revision)
);
create index gc_cash_counts_staff on public.gc_cash_counts(staff_id,created_at desc);
alter table public.gc_cash_counts enable row level security;
revoke all on public.gc_cash_counts from public,anon,authenticated,service_role;
grant select,insert on public.gc_cash_counts to service_role;
create policy gc_cash_counts_service on public.gc_cash_counts to service_role using (true) with check (true);

create function public.gc_cash_snapshot(p_day date)
returns table(branch text,currency text,opening numeric,receipts numeric,disbursements numeric,
  expected numeric,ledger_version text,revision int,counted numeric,difference numeric,
  closed_at timestamptz,closed_by text,note text,stale boolean)
language sql stable security invoker set search_path=''
as $$
  with pairs(branch,currency) as (values ('hawler','IQD'),('hawler','USD'),('dubai','AED'),('dubai','USD')),
  amounts as (
    select b.branch,b.currency,
      coalesce(sum(case when e.direction='out' then -e.amount else e.amount end)
        filter(where e.entry_date<p_day or e.direction='opening'),0) as opening,
      coalesce(sum(e.amount) filter(where e.entry_date=p_day and e.direction='in'),0) as receipts,
      coalesce(sum(e.amount) filter(where e.entry_date=p_day and e.direction='out'),0) as disbursements,
      md5(coalesce(string_agg(concat_ws('/',e.id,e.entry_date,e.direction,e.amount),',' order by e.id)
        filter(where e.id is not null),'')) as fingerprint
    from pairs b left join public.ledger_cash_entries e
      on e.branch=b.branch and e.currency=b.currency and e.entry_date<=p_day
    group by b.branch,b.currency
  )
  select a.branch,a.currency,a.opening,a.receipts,a.disbursements,a.opening+a.receipts-a.disbursements,
    a.fingerprint,coalesce(c.revision,0),c.counted,c.difference,c.created_at,s.full_name,c.note,
    c.id is not null and c.ledger_version<>a.fingerprint
  from amounts a
  left join lateral (select * from public.gc_cash_counts v where v.branch=a.branch and v.currency=a.currency
      and v.business_day=p_day order by revision desc limit 1) c on true
  left join public.staff s on s.id=c.staff_id order by a.branch,a.currency;
$$;

create function public.gc_close_cash(p_actor uuid,p_id uuid,p_day date,p_branch text,p_currency text,
  p_counted numeric,p_version text,p_revision integer,p_note text)
returns uuid language plpgsql security invoker set search_path=''
as $$
declare
  v record;
  prior public.gc_cash_counts;
  who public.staff;
  reason text := nullif(btrim(p_note),'');
begin
  select * into who from public.staff where id=p_actor and is_active and role in ('super_admin','admin','accountant','finance');
  if not found then raise exception 'gc_forbidden'; end if;
  if p_day is null or p_day>(now() at time zone 'Asia/Baghdad')::date or p_counted is null or p_counted<0
     or p_counted>99999999999999 or p_counted<>round(p_counted,case when p_currency='IQD' then 0 else 2 end)
     or length(reason)>400 then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('count:'||p_day::text||p_branch||p_currency,0));
  select * into prior from public.gc_cash_counts where id=p_id;
  if found then
    if prior.staff_id=p_actor and prior.business_day=p_day and prior.branch=p_branch and prior.currency=p_currency
        and prior.counted=p_counted and prior.ledger_version=p_version and prior.note is not distinct from reason
    then return prior.id; end if;
    raise exception 'gc_conflict';
  end if;
  select * into v from public.gc_cash_snapshot(p_day) b where b.branch=p_branch and b.currency=p_currency;
  if not found then raise exception 'gc_invalid'; end if;
  if v.revision is distinct from p_revision or v.ledger_version is distinct from p_version then raise exception 'gc_conflict'; end if;
  if (p_counted<>v.expected or v.revision>0) and reason is null then raise exception 'gc_reason_required'; end if;
  if v.revision>0 and not v.stale and p_counted=v.counted then raise exception 'gc_already_closed'; end if;
  insert into public.gc_cash_counts(id,business_day,branch,currency,counted,expected,ledger_version,revision,note,staff_id)
  values(p_id,p_day,p_branch,p_currency,p_counted,v.expected,p_version,v.revision+1,reason,p_actor);
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
  values(p_actor,who.full_name,'finance.close_cash',p_id::text,
    jsonb_build_object('branch',p_branch,'currency',p_currency,'day',p_day,'revision',v.revision+1)::text);
  return p_id;
end;
$$;

-- Extra load costs are either assigned from the existing expense book once,
-- or entered separately. Never count a link as another company-wide expense.
create table public.gc_load_expenses(
  id uuid primary key,
  load_id uuid not null references public.cargo_loads(id),
  company_cost_id uuid unique references public.company_cost_entries(id),
  description text not null check(length(btrim(description)) between 2 and 180),
  amount numeric(18,2) not null check(amount>0),
  currency text not null check(currency in ('USD','IQD','AED','CNY')),
  units_per_usd numeric(18,6) not null check(units_per_usd>0),
  usd numeric(20,2) generated always as (round(amount/units_per_usd,2)) stored,
  created_at timestamptz not null default now(),
  staff_id uuid not null references public.staff(id),
  check(currency<>'USD' or units_per_usd=1)
);
create index gc_load_expenses_load on public.gc_load_expenses(load_id,created_at desc);
create index gc_load_expenses_staff on public.gc_load_expenses(staff_id);
alter table public.gc_load_expenses enable row level security;
revoke all on public.gc_load_expenses from public,anon,authenticated,service_role;
grant select,insert on public.gc_load_expenses to service_role;
create policy gc_load_expenses_service on public.gc_load_expenses to service_role using (true) with check (true);

create function public.gc_add_load_expense(p_actor uuid,p_id uuid,p_load uuid,p_cost uuid,p_description text,
  p_amount numeric,p_currency text,p_rate numeric)
returns uuid language plpgsql security invoker set search_path=''
as $$
declare
  who text;
  line public.gc_load_expenses;
  company public.company_cost_entries;
begin
  select full_name into who from public.staff where id=p_actor and is_active and role in ('super_admin','admin','accountant');
  if not found then raise exception 'gc_forbidden'; end if;
  perform pg_advisory_xact_lock(hashtextextended('expense:'||p_id::text,0));
  select * into line from public.gc_load_expenses where id=p_id;
  if found then
    if line.load_id=p_load and line.staff_id=p_actor and line.company_cost_id is not distinct from p_cost
      and line.amount=p_amount and line.currency=p_currency and line.units_per_usd=p_rate and line.description=btrim(p_description)
    then return p_id; end if;
    raise exception 'gc_conflict';
  end if;
  perform 1 from public.cargo_loads where id=p_load and status<>'closed' for update;
  if not found then raise exception 'gc_load_closed'; end if;
  if p_cost is not null then
    select * into company from public.company_cost_entries where id=p_cost;
    if not found or company.amount is distinct from p_amount or company.currency is distinct from p_currency then
      raise exception 'gc_conflict';
    end if;
  end if;
  if p_amount<>round(p_amount,case when p_currency='IQD' then 0 else 2 end) or p_rate<>round(p_rate,6)
     or p_rate<=0 or p_amount<=0 or p_rate>10000000 or p_amount>99999999999999 then raise exception 'gc_invalid'; end if;
  insert into public.gc_load_expenses(id,load_id,company_cost_id,description,amount,currency,units_per_usd,staff_id)
  values(p_id,p_load,p_cost,btrim(p_description),p_amount,p_currency,p_rate,p_actor);
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
  values(p_actor,who,'finance.load_expense',p_id::text,jsonb_build_object('load',p_load,'linked',p_cost is not null)::text);
  return p_id;
end;
$$;

create view public.gc_load_results with (security_invoker=true) as
with typed as (
  select i.load_id,i.item_type,count(*) as lines,
    count(*) filter(where i.rate_usd_per_kg is null or i.amount_usd is null or
      (case when i.billing_unit='cbm' then i.cbm else i.weight_kg end) is null) as missing,
    sum(i.amount_usd) as billed,sum(case when i.billing_unit='cbm' then i.cbm else i.weight_kg end) as quantity
  from public.cargo_load_items i group by i.load_id,i.item_type
), rated as (
  select t.*,case when (l.carrier_rates->>t.item_type) ~ '^[0-9]+([.][0-9]+)?$'
    then (l.carrier_rates->>t.item_type)::numeric else c.carrier_usd_per_kg end as rate
  from typed t join public.cargo_loads l on l.id=t.load_id
  left join public.cargo_rate_card c on c.item_type=t.item_type and c.origin=l.origin and c.mode=l.mode
), calculated as (
  select l.id,l.load_code,l.origin,l.mode,l.status,l.closed_at,l.arrived_at,
    coalesce(sum(r.lines),0)::int as lines,coalesce(sum(r.missing),0)::int as missing,
    count(*) filter(where r.rate is null and r.load_id is not null and l.final_cost_usd is null)::int as missing_costs,
    round(coalesce(sum(r.billed),0),2) as billed,
    coalesce(l.final_cost_usd,sum(round(r.quantity*r.rate,2))) as carrier,
    l.final_cost_usd is not null as final_cost,
    coalesce((select sum(x.usd) from public.gc_load_expenses x where x.load_id=l.id),0) as expenses,
    coalesce((select sum(x.usd) from public.gc_load_expenses x where x.load_id=l.id and x.company_cost_id is not null),0) as allocated
  from public.cargo_loads l left join rated r on r.load_id=l.id group by l.id
)
select id,load_code,origin,mode,status,closed_at,arrived_at,lines,missing,missing_costs,billed,
  case when missing_costs=0 and (final_cost or missing=0) then carrier end as carrier,final_cost,expenses,allocated,
  case when missing=0 and missing_costs=0 and lines>0 then billed-carrier-expenses end as net
from calculated;

-- Age only outstanding amounts. For cargo, replay the same oldest-load-first
-- allocation as the posting function, including partial and voided payments.
-- Invoice and shipment balances replace one another, never add together.
create view public.gc_debt_aging with (security_invoker=true) as
with payment_totals as (
  select customer_key,coalesce(sum(amount_usd) filter(where voided_at is null),0) as paid
  from public.cargo_payments group by customer_key
), cargo as (
  select i.customer_key,i.gc_code,i.customer_label,i.erbil_arrived_at,
    case when p.customer_key is null then case when i.payment_status='paid' then 0 else i.amount_usd end
    else least(i.amount_usd,greatest(0,sum(i.amount_usd) over(
      partition by i.customer_key order by l.opened_at,i.created_at,i.id rows between unbounded preceding and current row)-p.paid)) end as due
  from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
  left join payment_totals p on p.customer_key=i.customer_key
  where i.amount_usd>0
), obligations as (
  select 'cargo' as source,customer_key as account,gc_code,customer_label as label,'USD' as currency,due,
    (erbil_arrived_at at time zone 'Asia/Baghdad')::date as due_day from cargo
  union all
  select 'invoice',coalesce(i.customer_user_id::text,s.directory_customer_id::text,s.customer_gc_code,i.id::text),
    coalesce(d.gc_code,s.customer_gc_code),coalesce(d.name,i.bill_to_name,s.customer_name),upper(i.currency),
    i.total-coalesce(i.paid_total,0),coalesce((i.due_at at time zone 'Asia/Baghdad')::date,i.invoice_date,
      (i.issued_at at time zone 'Asia/Baghdad')::date)
  from public.shipment_invoices i left join public.shipments s on s.id::text=i.shipment_id
  left join public.customer_directory d on d.auth_user_id=i.customer_user_id
  where i.status in ('issued','partially_paid','overdue')
  union all
  select 'shipment',coalesce(s.customer_user_id::text,s.directory_customer_id::text,s.customer_gc_code,s.id::text),
    s.customer_gc_code,s.customer_name,upper(coalesce(s.currency,'USD')),s.total_amount-coalesce(s.paid_amount,0),null::date
  from public.shipments s where s.archived_at is null and coalesce(s.status,'') not in ('cancelled','canceled','void')
    and not exists(select 1 from public.shipment_invoices i where i.shipment_id=s.id::text and i.status not in ('draft','void'))
), aged as (
  select *,(now() at time zone 'Asia/Baghdad')::date-due_day as days from obligations where due>0
)
select source,account,max(gc_code) as gc_code,max(label) as label,currency,sum(due) as total,
  coalesce(sum(due) filter(where days<=0),0) as current_due,
  coalesce(sum(due) filter(where days between 1 and 29),0) as under30,
  coalesce(sum(due) filter(where days between 30 and 59),0) as days30,
  coalesce(sum(due) filter(where days between 60 and 89),0) as days60,
  coalesce(sum(due) filter(where days>=90),0) as days90,
  coalesce(sum(due) filter(where days is null),0) as undated
from aged group by source,account,currency;

revoke all on public.gc_debt_aging,public.gc_load_results from public,anon,authenticated,service_role;
grant select on public.gc_debt_aging,public.gc_load_results to service_role;
revoke all on function public.gc_cash_snapshot(date),
  public.gc_close_cash(uuid,uuid,date,text,text,numeric,text,integer,text),
  public.gc_add_load_expense(uuid,uuid,uuid,uuid,text,numeric,text,numeric) from public,anon,authenticated;
grant execute on function public.gc_cash_snapshot(date),
  public.gc_close_cash(uuid,uuid,date,text,text,numeric,text,integer,text),
  public.gc_add_load_expense(uuid,uuid,uuid,uuid,text,numeric,text,numeric) to service_role;
