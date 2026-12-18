-- A single read-only owner snapshot. Date filters apply to flows. Current
-- balances, open work and physical stock are labelled separately because the
-- older records do not preserve every historical state change.
create index gc_trip_events_by_day on public.gc_trip_events(created_at) where stop_id is not null;
create index gc_activity_by_receipt on public.cargo_parcels(received_on) where kind='carrier';
create index gc_stocktake_by_day on public.gc_stocktake_results(created_at);

-- Apply cargo payments across the customer's entire account before grouping
-- by origin. Aggregating by branch first would spend a payment more than once.
create view public.gc_branch_dues with (security_invoker=true) as
with paid as (
  select customer_key,coalesce(sum(amount_usd) filter(where voided_at is null),0) as amount
  from public.cargo_payments group by customer_key
), open_amounts as (
  select l.origin as branch,'cargo' as source,'USD' as currency,
    (i.erbil_arrived_at at time zone 'Asia/Baghdad')::date as due_on,
    case when p.customer_key is null then case when i.payment_status='paid' then 0 else i.amount_usd end
      else least(i.amount_usd,greatest(0,sum(i.amount_usd) over(
        partition by i.customer_key order by l.opened_at,i.created_at,i.id rows between unbounded preceding and current row)-p.amount)) end as due
  from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
  left join paid p on p.customer_key=i.customer_key where i.amount_usd>0
  union all
  select s.branch,'invoice',upper(i.currency),coalesce((i.due_at at time zone 'Asia/Baghdad')::date,i.invoice_date,
    (i.issued_at at time zone 'Asia/Baghdad')::date),i.total-coalesce(i.paid_total,0)
  from public.shipment_invoices i left join public.shipments s on s.id::text=i.shipment_id
  where i.status in ('issued','partially_paid','overdue')
  union all
  select s.branch,'shipment',upper(coalesce(s.currency,'USD')),null::date,s.total_amount-coalesce(s.paid_amount,0)
  from public.shipments s where s.archived_at is null and coalesce(s.status,'') not in ('cancelled','canceled','void')
    and not exists(select from public.shipment_invoices i where i.shipment_id=s.id::text and i.status not in ('draft','void'))
), split as (
  select case lower(branch) when 'erbil' then 'hawler' when 'hawler' then 'hawler' when 'uae' then 'dubai'
    when 'dubai' then 'dubai' when 'china' then 'china' when 'usa' then 'usa' else 'unknown' end as branch,
    source,currency,due,(now() at time zone 'Asia/Baghdad')::date-due_on as age
  from open_amounts where due>0
)
select branch,source,currency,sum(due) as total,coalesce(sum(due) filter(where age>=30),0) as older,
  coalesce(sum(due) filter(where age is null),0) as undated
from split group by branch,source,currency;
revoke all on public.gc_branch_dues from public,anon,authenticated;
grant select on public.gc_branch_dues to service_role;

create function public.gc_management_report(p_actor uuid,p_period text,p_day date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  today date:=(now() at time zone 'Asia/Baghdad')::date;
  first_day date; last_day date; lo timestamptz; hi timestamptz;
  money jsonb; balances jsonb; goods jsonb; teams jsonb; routes jsonb; tasks jsonb;
begin
  if not exists(select from public.staff where id=p_actor and is_active and role='super_admin')
    then raise exception 'gc_forbidden'; end if;
  if p_period is null or p_period not in ('day','month','year') or p_day is null
     or p_day<'1900-01-01' or p_day>today then raise exception 'gc_invalid'; end if;
  first_day:=date_trunc(p_period,p_day::timestamp)::date;
  last_day:=least(today,(first_day+case p_period when 'day' then interval '1 day'
    when 'month' then interval '1 month' else interval '1 year' end)::date-1);
  lo:=first_day::timestamp at time zone 'Asia/Baghdad';
  hi:=(last_day+1)::timestamp at time zone 'Asia/Baghdad';
  money:=public.gc_period_totals(first_day,last_day);
  -- Include each opening exactly once. Mid-period openings are a separate
  -- adjustment, never money received or revenue.
  with movements as (
    select branch,currency,coalesce(sum(amount) filter(where direction='in'),0) receipts,
      coalesce(sum(amount) filter(where direction='out'),0) disbursements,
      coalesce(sum(amount) filter(where direction='opening' and entry_date>first_day),0) adjustment
    from public.ledger_cash_entries where entry_date between first_day and last_day and branch is not null
    group by branch,currency
  ), rows as (
    select c.branch,c.currency,
      c.expected-coalesce(m.receipts,0)+coalesce(m.disbursements,0)-coalesce(m.adjustment,0) as opening,
      coalesce(m.adjustment,0) as adjustment,coalesce(m.receipts,0) as receipts,coalesce(m.disbursements,0) as disbursements,
      c.expected,c.counted,case when not c.stale then c.difference end as difference,c.stale
    from public.gc_cash_snapshot(last_day) c left join movements m using(branch,currency)
  )
  select jsonb_agg(to_jsonb(r) order by r.branch,r.currency) into balances from rows r;

  with items as (
    select p.kind,l.origin,coalesce(p.received_on,(p.created_at at time zone 'Asia/Baghdad')::date) as received,
      case when l.status in ('shipped','arrived','closed') then l.shipped_at end as shipped,
      coalesce(p.erbil_scanned_at,i.erbil_arrived_at) as arrived,coalesce(p.delivered_at,i.delivered_at) as delivered
    from public.cargo_parcels p join public.cargo_loads l on l.id=p.load_id
    join public.cargo_load_items i on i.id=p.item_id and i.load_id=p.load_id
    where p.kind in ('carrier','sticker')
  ), movements as (
    select kind,origin as depot,count(*) filter(where received between first_day and last_day) as incoming,
      count(*) filter(where shipped>=lo and shipped<hi) as outgoing from items group by 1,2
    union all
    select kind,'hawler',count(*) filter(where arrived>=lo and arrived<hi),
      count(*) filter(where delivered>=lo and delivered<hi) from items group by 1
  ), current_units as (
    select kind,depot,count(*) as units,count(*) filter(where condition='hold') as held,
      count(*) filter(where condition='damage') as damaged
    from public.gc_current_inventory group by kind,depot
  ), rows as (
    select kind,depot,coalesce(incoming,0) as incoming,coalesce(outgoing,0) as outgoing,
      coalesce(units,0) as units,coalesce(held,0) as held,coalesce(damaged,0) as damaged
    from movements full join current_units using(kind,depot)
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.kind,r.depot),'[]') into goods from rows r;

  with logged as (
    select staff_id,count(*) as actions,count(*) filter(where action='cargo.scan_review') as reviews
    from public.staff_activity_log where created_at>=lo and created_at<hi group by 1
  ), received as (
    select created_by as actor,count(*) as scanned from public.cargo_parcels where kind='carrier'
     and coalesce(received_on,(created_at at time zone 'Asia/Baghdad')::date) between first_day and last_day group by 1
  ), stops as (
    select actor,count(*) filter(where kind='delivered') as deliveries,
      count(distinct stop_id) filter(where kind='returned') as returns,
      count(distinct stop_id) filter(where kind='delayed') as delays
    from public.gc_trip_events where stop_id is not null and created_at>=lo and created_at<hi group by 1
  ), counts as (
    select actor,count(*) as counts,sum(expected-matched+extra) as differences
    from public.gc_stocktake_results where created_at>=lo and created_at<hi group by 1
  ), rows as (
    select s.full_name as name,coalesce(a.actions,0) as actions,coalesce(a.reviews,0) as reviews,coalesce(p.scanned,0) as scanned,
      coalesce(t.deliveries,0) as deliveries,coalesce(t.returns,0) as returns,coalesce(t.delays,0) as delays,
      coalesce(k.counts,0) as counts,coalesce(k.differences,0) as differences
    from public.staff s left join logged a on s.id=a.staff_id left join received p on s.id=p.actor
    left join stops t on s.id=t.actor left join counts k on s.id=k.actor
    where s.is_active or coalesce(a.staff_id,p.actor,t.actor,k.actor) is not null
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.actions desc,r.name),'[]') into teams from rows r;

  select jsonb_build_object('planned',(select count(*) from public.gc_trips where day between first_day and last_day),
    'delivered',count(distinct stop_id) filter(where kind='delivered'),
    'delayed',count(distinct stop_id) filter(where kind='delayed'),
    'returned',count(distinct stop_id) filter(where kind='returned'),
    'cancelled',count(distinct stop_id) filter(where kind='cancelled'))
  into routes from public.gc_trip_events where stop_id is not null and created_at>=lo and created_at<hi;

  select jsonb_build_object(
    'unassigned',(select count(*) from public.ledger_cash_entries where branch is null or entry_date is null),
    'decisions',(select count(*) from public.gc_finance_requests f where not exists(
        select from public.gc_finance_decisions d where d.request_id=f.id)),
    'gaps',(select count(*) from public.gc_cost_gaps),
    'refunds',(select count(distinct payment_session_id) from public.payment_webhook_events where processing_error='review_refund'),
    'failed',(select count(*) from public.notification_outbox where status='failed'),
    'low',(select count(*) from public.gc_delivery_ratings r where score<=2 and not exists(
        select from public.gc_rating_reviews v where v.rating_id=r.id)),
    'cases',(select count(*) from public.gc_cases where status in ('opened','reviewing','needs_info')),
    'flags',coalesce((select jsonb_object_agg(kind,n) from (select kind,count(*) n from public.gc_warehouse_flags group by kind) f),'{}')
  ) into tasks;
  return jsonb_build_object('checked_at',now(),'period',p_period,'day',p_day,'totals',money,'cash',balances,
    'inventory',goods,'staff',teams,'trips',routes,'attention',tasks,
    'dues',coalesce((select jsonb_agg(to_jsonb(d) order by d.branch,d.source,d.currency) from public.gc_branch_dues d),'[]'),
    'ratings',(select jsonb_build_object('count',count(*),'average',round(avg(score),2)) from public.gc_delivery_ratings
      where created_at>=lo and created_at<hi),
    'loans',coalesce((select jsonb_agg(to_jsonb(x) order by side) from (select side,count(*) as n,
      coalesce(sum(amount_usd),0) as usd,coalesce(sum(amount_iqd),0) as iqd,coalesce(sum(amount_aed),0) as aed,
      count(*) filter(where entry_date is null) as undated from public.ledger_loans where status='open' group by side)x),'[]'));
end $$;
revoke all on function public.gc_management_report(uuid,text,date) from public,anon,authenticated;
grant execute on function public.gc_management_report(uuid,text,date) to service_role;
