-- Custody and remittance are different events. This journal never posts to
-- customer balances, cash drawers, expenses, or delivery records. Whole IQD
-- represents merchandise only. The separate delivery fee is never netted.
set local lock_timeout = '2s';

create table public.gc_carrier_cash_events (
  id uuid primary key,
  shipment_id uuid not null references public.gc_iraq_shipments(id),
  revision integer not null check(revision>0),
  actor uuid not null references public.staff(id),
  recorded_at timestamptz not null default clock_timestamp(),
  delivery text not null check(delivery in ('carrier','delivered','returned','review')),
  kind text not null check(kind in ('expected','received','void')),
  iqd bigint,
  reference text not null check(length(btrim(reference)) between 2 and 80 and reference!~'[[:cntrl:]]'),
  reverses uuid,
  unique(shipment_id,revision),
  unique(shipment_id,id),
  foreign key(shipment_id,reverses) references public.gc_carrier_cash_events(shipment_id,id),
  check((kind='void' and reverses is not null and reverses<>id and iqd is null)
      or (kind<>'void' and reverses is null and iqd is not null and iqd between 1 and 9999999999))
);
create unique index gc_carrier_cash_reversal on public.gc_carrier_cash_events(shipment_id,reverses) where reverses is not null;
create index gc_carrier_cash_actor on public.gc_carrier_cash_events(actor,recorded_at desc);
alter table public.gc_carrier_cash_events enable row level security;
revoke all on public.gc_carrier_cash_events from public,anon,authenticated,service_role;
grant select,insert on public.gc_carrier_cash_events to service_role;
create policy carrier_cash_server on public.gc_carrier_cash_events to service_role using(true) with check(true);

-- One waybill can cover many items, even across loads. Collapse custody
-- and money independently so neither amount is multiplied by the line count.
create view public.gc_carrier_balances_v1 with (security_invoker=true) as
with custody as (
  select m.shipment_id, count(*) as lines,
    string_agg(distinct i.gc_code, ', ' order by i.gc_code) as gc,
    case when count(m.result_id)=0 then 'carrier'
         when count(*) filter(where r.state='delivered')=count(*) then 'delivered'
         when count(*) filter(where r.state='returned')=count(*) then 'returned'
         else 'review' end as delivery,
    max(r.finished_at) as finished_at
  from public.gc_iraq_members m
  join public.cargo_load_items i on i.id=m.item_id
  left join public.gc_iraq_results r on r.id=m.result_id and r.shipment_id=m.shipment_id
  group by m.shipment_id
), amounts as (
  select e.shipment_id,max(e.revision) as revision,
    max(e.iqd) filter(where e.kind='expected' and x.id is null) as expected,
    sum(e.iqd) filter(where e.kind='received' and x.id is null)::bigint as received,
    (array_agg(e.id order by e.revision desc) filter(where e.kind<>'void' and x.id is null))[1] as last_event
  from public.gc_carrier_cash_events e left join public.gc_carrier_cash_events x
    on x.shipment_id=e.shipment_id and x.reverses=e.id
  group by e.shipment_id
), legs as (
  select s.id,s.carrier,s.tracking,s.sent_at,c.gc,c.lines,c.finished_at,coalesce(c.delivery,'review') as delivery,
    coalesce(a.revision,0) as revision,a.expected,coalesce(a.received,0) as received,a.last_event
  from public.gc_iraq_shipments s left join custody c on c.shipment_id=s.id left join amounts a on a.shipment_id=s.id
)
select l.*,
  case when delivery='review' or (delivery<>'delivered' and received>0) or received>coalesce(expected,0) then 'review'
    when delivery='returned' then 'returned' when expected is null then 'unpriced'
    when delivery='carrier' then 'transit' when received=expected then 'settled'
    when received>0 then 'partial' else 'open' end as state,
  case when delivery='delivered' then expected-received end as outstanding
from legs l;
revoke all on public.gc_carrier_balances_v1 from public,anon,authenticated,service_role;
grant select on public.gc_carrier_balances_v1 to service_role;

create function public.gc_carrier_cash_board_v1(
  p_actor uuid, p_shipment uuid, p_tab text, p_find text, p_carrier text, p_page integer
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  leg public.gc_carrier_balances_v1;
  result jsonb;
  per_page constant integer:=15;
begin
  if not exists(select 1 from public.staff where id=p_actor and is_active and active is not false
    and role in ('super_admin','admin','accountant','finance')) then raise exception 'gc_forbidden'; end if;
  if p_tab is null or p_tab not in ('all','due','unpriced','transit','partial','settled','review','returned')
    or p_page is null or p_page not between 0 and 100000 or p_find is null or length(p_find)>80
    or length(p_carrier)>80 then raise exception 'gc_invalid'; end if;
  if p_shipment is not null then
    select * into leg from public.gc_carrier_balances_v1 where id=p_shipment;
    if not found then raise exception 'gc_conflict'; end if;
    select jsonb_build_object('leg',to_jsonb(leg),'page',p_page,'more',leg.revision>(p_page+1)*per_page,
      'events',coalesce(jsonb_agg(to_jsonb(h) order by h.revision desc),'[]'::jsonb)) into result
    from (
      select e.id,e.revision,e.kind,e.iqd,e.reference,e.recorded_at,w.full_name as staff,
        orig.revision as reversed_entry,undo.revision as voided_by
      from public.gc_carrier_cash_events e join public.staff w on w.id=e.actor
      left join public.gc_carrier_cash_events orig on orig.shipment_id=e.shipment_id and orig.id=e.reverses
      left join public.gc_carrier_cash_events undo on undo.shipment_id=e.shipment_id and undo.reverses=e.id
      where e.shipment_id=p_shipment order by e.revision desc limit per_page offset p_page*per_page
    ) h;
    return result;
  end if;

  with matched as materialized (
    select * from public.gc_carrier_balances_v1 b
    where (p_carrier is null or lower(btrim(b.carrier))=lower(btrim(p_carrier)))
      and (btrim(p_find)='' or strpos(lower(b.tracking),lower(btrim(p_find)))>0 or
        strpos(lower(b.carrier),lower(btrim(p_find)))>0 or strpos(lower(b.gc),lower(btrim(p_find)))>0)
  ), totals as (
    select count(*) as shipments, count(*) filter(where state='unpriced') as unpriced,
      count(*) filter(where state='review') as review,
      count(*) filter(where state in ('open','partial')) as due,
      coalesce(sum(expected) filter(where state='transit'),0) as in_transit,
      coalesce(sum(expected) filter(where state in ('open','partial','settled')),0) as expected,
      coalesce(sum(received) filter(where state in ('open','partial','settled')),0) as received,
      coalesce(sum(outstanding) filter(where state in ('open','partial')),0) as outstanding
    from matched
  ), filtered as (
    select *,count(*) over() as qty from matched
    where p_tab='all' or state=p_tab or (p_tab='due' and state in ('open','partial'))
    order by case when state='review' then 0 when state in ('open','partial') then 1 when state='unpriced' then 2
      when state='transit' then 3 else 4 end,
      case when state in ('open','partial') then finished_at end, sent_at desc,id
    limit per_page offset p_page*per_page
  )
  select jsonb_build_object('totals',(select to_jsonb(t) from totals t),'page',p_page,
    'more',coalesce(max(f.qty),0)>(p_page+1)*per_page,
    'rows',coalesce(jsonb_agg(to_jsonb(f)-'qty'-'last_event'),'[]'::jsonb)) into result from filtered f;
  return result;
end $$;
revoke all on function public.gc_carrier_cash_board_v1(uuid,uuid,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.gc_carrier_cash_board_v1(uuid,uuid,text,text,text,integer) to service_role;

-- Serialize only reconciliation for the same waybill. A simultaneous warehouse
-- update wins without waiting for an operator to close the review screen.
create function public.gc_carrier_cash_event_v1(
  p_actor uuid,p_key uuid,p_shipment uuid,p_revision integer,p_delivery text,
  p_kind text,p_iqd bigint,p_reference text,p_reverses uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  who public.staff;
  leg public.gc_carrier_balances_v1;
  prior public.gc_carrier_cash_events;
  ref text:=btrim(p_reference);
begin
  select * into who from public.staff where id=p_actor and is_active and active is not false
    and role in ('admin','super_admin','accountant');
  if not found or (p_kind='void' and who.role not in ('admin','super_admin')) then raise exception 'gc_forbidden'; end if;
  if p_key is null or p_shipment is null or p_revision is null or p_revision<0
    or p_kind is null or p_kind not in ('expected','received','void')
    or p_delivery is null or p_delivery not in ('carrier','delivered','returned','review')
    or ref is null or length(ref) not between 2 and 80 or ref~'[[:cntrl:]]'
    or (p_kind='void' and (length(ref)<6 or p_reverses is null or p_iqd is not null))
    or (p_kind<>'void' and (p_reverses is not null or p_iqd is null or p_iqd not between 1 and 9999999999))
    then raise exception 'gc_invalid'; end if;

  -- The client supplies a version and a unique attempt, never an account balance.
  if not pg_try_advisory_xact_lock(hashtextextended('carrier-cash:'||p_shipment::text,0))
    then raise exception 'gc_conflict'; end if;
  select * into prior from public.gc_carrier_cash_events where id=p_key;
  if found then
    if (prior.actor,prior.shipment_id,prior.revision-1,prior.delivery,prior.kind,prior.iqd,prior.reference,prior.reverses)
      is distinct from (p_actor,p_shipment,p_revision,p_delivery,p_kind,p_iqd,ref,p_reverses)
      then raise exception 'gc_conflict'; end if;
    return jsonb_build_object('saved',p_key,'revision',prior.revision,'replayed',true);
  end if;
  perform m.item_id from public.gc_iraq_members m where m.shipment_id=p_shipment
    order by m.item_id for share of m nowait;
  select * into leg from public.gc_carrier_balances_v1 where id=p_shipment;
  if not found or leg.revision<>p_revision or leg.delivery<>p_delivery then raise exception 'gc_conflict'; end if;
  if p_kind='expected' then
    if leg.state<>'unpriced' then raise exception 'gc_conflict'; end if;
  elsif p_kind='received' then
    if leg.state not in ('open','partial') then raise exception 'gc_conflict'; end if;
    if p_iqd>leg.outstanding then raise exception 'gc_invalid'; end if;
    -- A single transfer can cover several waybills but only one receipt per bill.
    if exists(select 1 from public.gc_carrier_cash_events e
      where e.shipment_id=p_shipment and e.kind='received'
        and lower(regexp_replace(e.reference,'[[:space:]]+','','g'))=lower(regexp_replace(ref,'[[:space:]]+','','g'))
        and not exists(select 1 from public.gc_carrier_cash_events x where x.shipment_id=p_shipment and x.reverses=e.id))
      then raise exception 'gc_duplicate_receipt'; end if;
  elsif leg.last_event is distinct from p_reverses then
    raise exception 'gc_conflict';
  end if;

  insert into public.gc_carrier_cash_events(id,shipment_id,revision,actor,delivery,kind,iqd,reference,reverses)
    values(p_key,p_shipment,p_revision+1,p_actor,p_delivery,p_kind,p_iqd,ref,p_reverses);
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(who.id,who.full_name,'finance.carrier_'||p_kind,p_shipment::text,
      jsonb_build_object('event',p_key,'revision',p_revision+1,'reverses',p_reverses)::text);
  return jsonb_build_object('saved',p_key,'revision',p_revision+1);
exception when lock_not_available or unique_violation then raise exception 'gc_conflict';
end $$;
revoke all on function public.gc_carrier_cash_event_v1(uuid,uuid,uuid,integer,text,text,bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.gc_carrier_cash_event_v1(uuid,uuid,uuid,integer,text,text,bigint,text,uuid) to service_role;
