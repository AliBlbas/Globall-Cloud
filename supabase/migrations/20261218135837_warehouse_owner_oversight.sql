-- Dated, customer-visible transit changes. An operator supplies an ETA or a
-- reason. No arbitrary delivery date is inferred from time spent in a depot.
create table public.gc_transit_updates (
  id uuid primary key,
  load_id uuid references public.cargo_loads(id),
  shipment_id uuid references public.shipments(id),
  eta_day date,
  reason text check(reason in ('customs','weather','carrier','documents','route','inspection','other')),
  staff_id uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  check(num_nonnulls(load_id,shipment_id)=1),
  check(eta_day is not null or reason is not null)
);
create index gc_transit_load on public.gc_transit_updates(load_id,created_at desc);
create index gc_transit_shipment on public.gc_transit_updates(shipment_id,created_at desc);
create index gc_transit_actor on public.gc_transit_updates(staff_id);
alter table public.gc_transit_updates enable row level security;
revoke all on public.gc_transit_updates from public,anon,authenticated,service_role;
grant select,insert on public.gc_transit_updates to service_role;
create policy gc_transit_service on public.gc_transit_updates to service_role using(true) with check(true);

create function public.gc_set_transit(p_actor uuid,p_id uuid,p_load uuid,p_shipment uuid,p_day date,p_reason text)
returns uuid language plpgsql security invoker set search_path=''
as $$
declare
  who text;
  prior public.gc_transit_updates;
begin
  select full_name into who from public.staff where id=p_actor and is_active and role in ('super_admin','admin');
  if not found then raise exception 'gc_forbidden'; end if;
  if num_nonnulls(p_load,p_shipment)<>1 or (p_day is null and p_reason is null)
     or p_day not between (now() at time zone 'Asia/Baghdad')::date-365 and (now() at time zone 'Asia/Baghdad')::date+730
  then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('transit:'||coalesce(p_load,p_shipment)::text,0));
  select * into prior from public.gc_transit_updates where id=p_id;
  if found then
    if prior.staff_id=p_actor and prior.load_id is not distinct from p_load and prior.shipment_id is not distinct from p_shipment
       and prior.eta_day is not distinct from p_day and prior.reason is not distinct from p_reason then return p_id; end if;
    raise exception 'gc_conflict';
  end if;
  if p_load is not null then
    perform 1 from public.cargo_loads where id=p_load and status in ('receiving','shipped');
  else
    perform 1 from public.shipments where id=p_shipment and archived_at is null
      and lower(coalesce(status,'')) not in ('delivered','completed','cancelled','canceled','void','returned');
  end if;
  if not found then raise exception 'gc_load_closed'; end if;
  insert into public.gc_transit_updates(id,load_id,shipment_id,eta_day,reason,staff_id)
  values(p_id,p_load,p_shipment,p_day,p_reason,p_actor);
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
  values(p_actor,who,'cargo.transit_update',coalesce(p_load,p_shipment)::text,
    jsonb_build_object('eta_day',p_day,'reason',p_reason)::text);
  return p_id;
end;
$$;

create view public.gc_transit_board with (security_invoker=true) as
with travel as (
  select 'load' as kind,l.id,l.load_code as code,l.origin,l.mode,l.status,
    coalesce(t.eta_day,(l.shipped_at at time zone 'Asia/Baghdad')::date+r.max_days) as eta_day,
    t.reason,t.eta_day is null and l.shipped_at is not null and r.max_days is not null as estimated
  from public.cargo_loads l left join lateral (
    select * from public.gc_transit_updates u where u.load_id=l.id order by u.created_at desc,u.id limit 1
  ) t on true left join lateral (
    select max(p.transit_max_days) as max_days from public.pricing_rates p where p.is_active
      and (case when lower(p.origin_key)='uae' then 'dubai' else lower(p.origin_key) end)=l.origin
      and lower(p.destination_key)='erbil' and lower(p.transport_mode)=l.mode and p.transit_max_days>0
      and (p.effective_from is null or p.effective_from<=(l.shipped_at at time zone 'Asia/Baghdad')::date)
      and (p.effective_to is null or p.effective_to>=(l.shipped_at at time zone 'Asia/Baghdad')::date)
  ) r on true where l.status in ('receiving','shipped')
  union all
  select 'shipment',s.id,coalesce(s.tracking_id,s.tracking_number),case when lower(s.origin_key)='uae' then 'dubai' else lower(s.origin_key) end,
    s.transport_mode,s.status,coalesce(t.eta_day,(s.eta at time zone 'Asia/Baghdad')::date),t.reason,false
  from public.shipments s left join lateral(
    select * from public.gc_transit_updates u where u.shipment_id=s.id order by u.created_at desc,u.id limit 1
  ) t on true where s.archived_at is null and lower(coalesce(s.status,'')) not in ('delivered','completed','cancelled','canceled','void','returned')
)
select *,eta_day-(now() at time zone 'Asia/Baghdad')::date as days_left from travel;

-- Alerts are live projections of depot records, so resolving a shortage or
-- changing an ETA does not leave a stale alert or generate repeated messages.
create view public.gc_warehouse_flags with (security_invoker=true) as
with lines as (
  select l.id,l.load_code,l.origin,i.id as item_id,i.gc_code,i.boxes,
    case when i.boxes>0 then i.boxes else count(p.id)::int end as expected,
    count(p.id)::int as registered,count(p.erbil_scanned_at)::int as scanned,l.status
  from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
  left join public.cargo_parcels p on p.item_id=i.id
  where l.status<>'closed' and i.delivered_at is null group by l.id,i.id
)
select 'missing' as kind,id as load_id,load_code as code,origin,item_id,gc_code,null::text as tracking,
  expected,scanned as actual,null::integer as days
from lines where status='arrived' and scanned<expected
union all
select 'extra',id,load_code,origin,item_id,gc_code,null,boxes,registered,null
from lines where boxes>0 and registered>boxes
union all
select 'late_'||kind,case when kind='load' then id end,code,origin,null,null,null,null,null,-days_left
from public.gc_transit_board where days_left<0
union all
select case when p.id is null then 'waiting' else 'wrong_owner' end,l.id,l.load_code,a.origin,p.item_id,d.gc_code,a.tracking_number,
  a.expected_boxes,null,(now() at time zone 'Asia/Baghdad')::date-(a.created_at at time zone 'Asia/Baghdad')::date
from public.cargo_prealerts a join public.customer_directory d on d.id=a.directory_customer_id
left join public.cargo_parcels p on p.tracking_number=a.tracking_number
left join public.cargo_loads l on l.id=p.load_id
where a.status='waiting' and ((p.id is not null and p.directory_customer_id is distinct from a.directory_customer_id)
  or (p.id is null and a.created_at<=now()-interval '7 days'));

-- Match finance reporting's Erbil day boundary, excluding the three known
-- demo entries. Shipment and cargo books stay distinct. Amounts in different
-- currencies are never added together or converted using an assumed rate.
create function public.gc_period_totals(p_start date,p_through date)
returns jsonb language sql stable security invoker set search_path=''
as $$
with bounds as (
 select p_start::timestamp at time zone 'Asia/Baghdad' as lo,
   (p_through+1)::timestamp at time zone 'Asia/Baghdad' as hi
), entries as (
 select upper(coalesce(s.currency,'USD')) as currency,coalesce(s.total_amount,0) as revenue,0::numeric as costs
 from public.shipments s,bounds b where s.archived_at is null and (s.created_at at time zone 'UTC')>=b.lo
   and (s.created_at at time zone 'UTC')<b.hi and coalesce(s.status,'') not in ('cancelled','canceled','void')
 union all
 select 'USD',case when lower(x.type)='income' then x.amount_usd else 0 end,
    case when lower(x.type) in ('expense','out','cost','refund') then x.amount_usd else 0 end
 from public.finance_transactions x,bounds b where (x.created_at at time zone 'UTC')>=b.lo and (x.created_at at time zone 'UTC')<b.hi
   and (x.gc_code='GC-TEST-001' and x.reference in ('TEST-FIN-INC-001','TEST-FIN-PAY-001','TEST-FIN-EXP-001')) is not true
 union all
 select c.currency,0,c.amount from public.company_cost_entries c,bounds b
   where c.occurred_at>=b.lo and c.occurred_at<b.hi
 union all
 select 'IQD',0,c.amount_iqd from public.company_costs c,bounds b where c.occurred_at>=b.lo and c.occurred_at<b.hi
), sums as (
 select currency,sum(revenue) as revenue,sum(costs) as costs,sum(revenue)-sum(costs) as net
 from entries group by currency
), loads as (
 select count(*)::int as closed,count(*) filter(where net is null)::int as incomplete,sum(billed) as revenue,
   case when count(*) filter(where net is null)=0 then coalesce(sum(net),0) end as net,
   sum(allocated) as linked_expenses
 from public.gc_load_results,bounds b where closed_at>=b.lo and closed_at<b.hi and status='closed'
)
select jsonb_build_object('book',coalesce((select jsonb_agg(to_jsonb(sums) order by currency) from sums),'[]'),
   'loads',(select to_jsonb(loads) from loads),'start',p_start,'through',p_through);
$$;

create function public.gc_owner_snapshot(p_actor uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare
  d date := (now() at time zone 'Asia/Baghdad')::date;
  lo timestamptz := d::timestamp at time zone 'Asia/Baghdad';
  hi timestamptz := (d+1)::timestamp at time zone 'Asia/Baghdad';
begin
  if not exists(select 1 from public.staff s where s.id=p_actor and s.is_active and s.role='super_admin')
  then raise exception 'gc_forbidden'; end if;
  return jsonb_build_object(
    'day',public.gc_period_totals(d,d),'month',public.gc_period_totals(date_trunc('month',d::timestamp)::date,d),
    'received',(select count(*) from public.cargo_parcels where received_on=d and kind<>'sticker'),
    'inbound',(select count(*) from public.cargo_parcels where erbil_scanned_at>=lo and erbil_scanned_at<hi),
    'cash',(select jsonb_agg(to_jsonb(x)) from public.gc_cash_snapshot(d) x),
    'unassigned',(select count(*) from public.ledger_cash_entries where branch is null),
    'debts',coalesce((select jsonb_agg(to_jsonb(x)) from (select currency,source,sum(total) as total,
      sum(days30+days60+days90) as overdue from public.gc_debt_aging group by currency,source order by currency,source) x),'[]'),
    'alerts',coalesce((select jsonb_object_agg(kind,n) from (select kind,count(*) n from public.gc_warehouse_flags group by kind) x),'{}'),
    'staff',coalesce((select jsonb_agg(to_jsonb(x) order by actions desc,name) from (
      select s.full_name as name,count(a.id)::int as actions,max(a.created_at) as last_at,
        count(a.id) filter(where a.action='cargo.scan_review')::int as reviews
      from public.staff s left join public.staff_activity_log a on a.staff_id=s.id and a.created_at>=lo and a.created_at<hi
      where s.is_active or a.id is not null group by s.id) x),'[]'),
    'outbox',coalesce((select jsonb_object_agg(status,n) from (
      select status,count(*) n from public.notification_outbox where status in ('failed','processing','pending') group by status) x),'{}'),
    'checked_at',now()
  );
end;
$$;
revoke all on public.gc_transit_board,public.gc_warehouse_flags from public,anon,authenticated,service_role;
grant select on public.gc_transit_board,public.gc_warehouse_flags to service_role;
revoke all on function public.gc_owner_snapshot(uuid),public.gc_period_totals(date,date),
 public.gc_set_transit(uuid,uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.gc_owner_snapshot(uuid),public.gc_period_totals(date,date),
 public.gc_set_transit(uuid,uuid,uuid,uuid,date,text) to service_role;
