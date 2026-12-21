-- No prior cash or payable is edited. A reminder is internal, and never an outbound message.
-- Age only outstanding amounts. For cargo, replay the same oldest-load-first
-- allocation as the posting function, including partial and voided payments.
-- Invoice and shipment balances replace one another, never add together.
create or replace view public.gc_debt_aging with (security_invoker=true) as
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
  coalesce(sum(due) filter(where days is null),0) as undated,
  max(days) as oldest_days,
  coalesce(sum(due) filter(where days between 7 and 14),0) as due7,
  coalesce(sum(due) filter(where days between 15 and 29),0) as due15,
  coalesce(sum(due) filter(where days>=30),0) as due30,
  case when max(days)>=30 then 30 when max(days)>=15 then 15 when max(days)>=7 then 7 end as reminder
from aged group by source,account,currency;

-- One reminder per account, receivable source and currency. Count once by the oldest
-- outstanding due date. Include only the overdue portion in the reminder, not new invoices.
create view public.gc_due_reminders with (security_invoker=true) as
  select reminder,currency,count(*) as accounts,sum(due7+due15+due30) as overdue
  from public.gc_debt_aging where reminder is not null group by reminder,currency;

-- An open expense request is not a posted charge. A tariff estimate is not a final invoice.
create view public.gc_cargo_margins with (security_invoker=true) as
  select l.*,p.waiting,p.awaiting_usd,
    case when l.lines=0 or l.net is null then 'incomplete'
         when p.waiting>0 then 'pending'
         when not l.final_cost then 'estimate'
         when l.status<>'closed' then 'open'
         else 'settled' end as confidence
  from public.gc_load_results l cross join lateral (
    select count(*) as waiting,coalesce(sum(round(q.amount/q.units_per_usd,2)),0) as awaiting_usd
    from public.gc_finance_requests q where q.kind='expense' and q.load_id=l.id
      and not exists(select 1 from public.gc_finance_decisions d where d.request_id=q.id)
  ) p;
revoke all on public.gc_debt_aging,public.gc_due_reminders,public.gc_cargo_margins from public,anon,authenticated,service_role;
grant select on public.gc_debt_aging,public.gc_due_reminders,public.gc_cargo_margins to service_role;

-- Attribute cargo revenue and direct costs once, to the origin at close, while the cash
-- receipt belongs to the drawer. Keep unrelated costs in original currencies without assumed FX.
create function public.gc_branch_month_v1(p_actor uuid,p_day date) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
  first_day date:=date_trunc('month',p_day::timestamp)::date;
  after_day date:=(first_day+interval '1 month')::date;
  from_stamp timestamptz:=first_day::timestamp at time zone 'Asia/Baghdad';
  to_stamp timestamptz:=after_day::timestamp at time zone 'Asia/Baghdad';
  result jsonb;
begin
  if not exists(select 1 from public.staff where id=p_actor and is_active and active is not false
      and role in ('super_admin','admin','finance','accountant')) then raise exception 'gc_forbidden'; end if;
  if p_day is null or p_day not between '1900-01-01' and '2199-12-31' then raise exception 'gc_invalid'; end if;
  with units as (
    select case origin when 'uae' then 'dubai' when 'erbil' then 'hawler' else coalesce(origin,'unknown') end as branch,
      m.* from public.gc_cargo_margins m where status='closed' and closed_at>=from_stamp and closed_at<to_stamp
  ), margins as (
    select branch,count(*) as loads,sum(billed) billed,sum(expenses) expenses,
      count(*) filter(where confidence<>'settled') as incomplete,
      case when count(net)=count(*) then sum(carrier) end as carrier,
      case when bool_and(confidence='settled') then sum(net) end as direct_net
      from units group by branch
  ), costs as (
    select case lower(c.branch) when 'erbil' then 'hawler' when 'uae' then 'dubai'
      when 'dubai' then 'dubai' when 'china' then 'china' when 'hawler' then 'hawler' when 'usa' then 'usa' else 'unknown' end as branch,
      upper(c.currency) currency,sum(c.amount) as amount,count(*) as entries
    from public.company_cost_entries c
    where c.occurred_at>=from_stamp and c.occurred_at<to_stamp
      and not exists(select 1 from public.gc_load_expenses x where x.company_cost_id=c.id)
    group by 1,2
  ), money as (
    select case lower(branch) when 'erbil' then 'hawler' when 'uae' then 'dubai'
      when 'dubai' then 'dubai' when 'china' then 'china' when 'hawler' then 'hawler' when 'usa' then 'usa' else 'unknown' end as branch,
      currency,coalesce(sum(amount) filter(where direction='in'),0) as received,
      coalesce(sum(amount) filter(where direction='out'),0) as spent
    from public.ledger_cash_entries
    where entry_date>=first_day and entry_date<after_day and direction in ('in','out') group by 1,2
  ), depots as (
    select * from (values('dubai'),('china'),('hawler')) d(branch)
    union select branch from margins union select branch from costs union select branch from money
  ), breakdown as (
    select d.branch,coalesce(m.loads,0) as loads,coalesce(m.incomplete,0) as incomplete,
      m.billed,m.carrier,m.expenses,m.direct_net,
      coalesce((select jsonb_agg(to_jsonb(c)-'branch' order by c.currency) from costs c where c.branch=d.branch),'[]') overhead,
      coalesce((select jsonb_agg(to_jsonb(a)-'branch' order by a.currency) from money a where a.branch=d.branch),'[]') cash,
      case when m.direct_net is not null and d.branch<>'unknown'
        and not exists(select 1 from costs c where c.branch='unknown' or (c.branch=d.branch and c.currency is distinct from 'USD'))
        and not exists(select 1 from public.gc_finance_requests q where q.kind='company' and q.branch=d.branch
          and q.business_day>=first_day and q.business_day<after_day
          and not exists(select 1 from public.gc_finance_decisions deci where deci.request_id=q.id))
        then m.direct_net-coalesce((select sum(amount) from costs c where c.branch=d.branch and c.currency='USD'),0)
      end as after_overhead
    from depots d left join margins m using(branch)
  )
  select jsonb_build_object('month',first_day,'branches',jsonb_agg(to_jsonb(b) order by
    case branch when 'dubai' then 1 when 'china' then 2 when 'hawler' then 3 else 4 end,branch))
    into result from breakdown b;
  return result;
end $$;

-- Reuses the append-only drawer counts and the existing month lock. A signed day
-- becomes visibly stale after a late entry or recount. Never change the ledger to force a balance.
create table public.gc_cash_day_reviews(
  id uuid primary key,
  business_day date not null,
  fingerprint text not null check(length(fingerprint)=64),
  staff_id uuid not null references public.staff(id),
  created_at timestamptz not null default clock_timestamp(),
  summary jsonb not null,
  unique(business_day,fingerprint)
);
create index gc_cash_day_staff on public.gc_cash_day_reviews(staff_id);
create index gc_cash_day_latest on public.gc_cash_day_reviews(business_day,created_at desc);
alter table public.gc_cash_day_reviews enable row level security;
revoke all on public.gc_cash_day_reviews from public,anon,authenticated,service_role;
grant select,insert on public.gc_cash_day_reviews to service_role;
create policy gc_cash_day_server on public.gc_cash_day_reviews to service_role using(true) with check(true);

create function public.gc_day_review_v1(p_actor uuid,p_day date,p_key uuid,p_version text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  who public.staff; previous public.gc_cash_day_reviews; report jsonb; version text; checks jsonb;
  used_count int; recount int; mismatches int; unmatched int; requests int; ready boolean; cutoff date;
begin
  select * into who from public.staff where id=p_actor and is_active and active is not false
    and role in ('super_admin','admin','finance','accountant');
  if not found then raise exception 'gc_forbidden'; end if;
  if p_day is null or p_day<'1900-01-01' or p_day>(now() at time zone 'Asia/Baghdad')::date then raise exception 'gc_invalid'; end if;
  if p_key is not null then
    if who.role not in ('super_admin','admin') then raise exception 'gc_forbidden'; end if;
    if p_version is null or length(p_version)<>64 then raise exception 'gc_invalid'; end if;
    perform pg_advisory_xact_lock(hashtextextended('gcday:'||p_day::text,0));
    select * into previous from public.gc_cash_day_reviews where id=p_key;
    if found then
      if previous.staff_id=p_actor and previous.business_day=p_day and previous.fingerprint=p_version
        then return jsonb_build_object('saved',p_key); end if;
      raise exception 'gc_conflict';
    end if;
  end if;
  cutoff:=public.gc_cash_lock_day();
  with live as (
    select s.branch,s.currency,s.ledger_version,s.revision,s.stale,s.difference,s.expected,s.counted
    from public.gc_cash_snapshot(p_day) s where s.revision>0 or exists(
      select 1 from public.ledger_cash_entries l where l.branch=s.branch and l.currency=s.currency and l.entry_date<=p_day)
  )
  select coalesce(jsonb_agg(to_jsonb(l) order by l.branch,l.currency),'[]'),count(*),
    count(*) filter(where l.stale or l.counted is null),count(*) filter(where not l.stale and l.difference<>0)
    into checks,used_count,recount,mismatches from live l;
  select count(*) into unmatched from public.ledger_cash_entries e where e.entry_date is null or
    (e.entry_date<=p_day and not exists(select 1 from public.gc_cash_snapshot(p_day) s where s.branch=e.branch and s.currency=e.currency));
  select count(*) into requests from public.gc_finance_requests r where r.kind='reconcile' and r.business_day<=p_day
    and not exists(select 1 from public.gc_finance_decisions d where d.request_id=r.id);
  ready:=used_count>0 and recount=0 and mismatches=0 and unmatched=0 and requests=0;
  report:=jsonb_build_object('day',p_day,'sheets',checks,'used',used_count,'recount',recount,'mismatch',mismatches,
    'unmatched',unmatched,'pending',requests);
  version:=encode(sha256(convert_to(report::text,'UTF8')),'hex');
  select * into previous from public.gc_cash_day_reviews where business_day=p_day order by created_at desc limit 1;
  if p_key is not null then
    if version<>p_version or previous.fingerprint=version then raise exception 'gc_conflict'; end if;
    if not ready then raise exception 'gc_missing_checks'; end if;
    if p_day<=cutoff then raise exception 'gc_period_locked'; end if;
    insert into public.gc_cash_day_reviews(id,business_day,fingerprint,staff_id,summary) values(p_key,p_day,version,p_actor,report);
    insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
      values(who.id,who.full_name,'finance.day_review',p_key::text,jsonb_build_object('day',p_day,'drawers',used_count)::text);
    return jsonb_build_object('saved',p_key);
  end if;
  return (report-'sheets')||jsonb_build_object('version',version,'ready',ready,'signed_at',previous.created_at,
    'signed_by',(select full_name from public.staff where id=previous.staff_id),
    'changed',previous.id is not null and previous.fingerprint<>version);
end $$;

revoke all on function public.gc_day_review_v1(uuid,date,uuid,text),public.gc_branch_month_v1(uuid,date) from public,anon,authenticated;
grant execute on function public.gc_day_review_v1(uuid,date,uuid,text),public.gc_branch_month_v1(uuid,date) to service_role;
