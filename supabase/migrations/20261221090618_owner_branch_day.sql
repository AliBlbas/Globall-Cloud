-- The organization appointment is checked against the live authenticated TOTP
-- session. No staff ID, role, dates or access claims are accepted from the browser.
create or replace function private.gc_owner_day_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  stamp timestamptz:=statement_timestamp();
  day_key date:=(stamp at time zone 'Asia/Baghdad')::date;
  starts timestamptz:=day_key::timestamp at time zone 'Asia/Baghdad';
  ends timestamptz:=(day_key+1)::timestamp at time zone 'Asia/Baghdad';
  level text; staff_json jsonb; totals jsonb; drawers jsonb; alerts jsonb; labels jsonb; late bigint; operations jsonb;
begin
  level:=private.gc_owner_state();
  if level='verify' then raise exception 'gc_verify_again' using errcode='42501'; end if;
  if level is distinct from 'active' or not private.is_super_admin() then raise exception 'gc_forbidden' using errcode='42501'; end if;

  -- A parcel is one carrier label. After packing, loading and Erbil count physical
  -- units instead. Keep these different metrics separate even on shared cartons.
  with activity as (
    select staff_id as actor, count(*) as entries, count(*) filter(where action='cargo.scan_review') as reviews,
      max(created_at) as latest from public.staff_activity_log
      where created_at>=starts and created_at<ends group by staff_id
  ), incoming as (
    select created_by as actor,count(*) as n,max(created_at) as latest from public.cargo_parcels
      where created_at>=starts and created_at<ends group by created_by
  ), loading as (
    select actor,count(*) as n,max(scanned_at) as latest from public.gc_loading_checks
      where scanned_at>=starts and scanned_at<ends and voided_at is null group by actor
  ), sent as (
    select d.actor,count(*) as n,max(d.dispatched_at) as latest from public.gc_loading_departures d
      join public.cargo_loads l on l.id=d.load_id and l.loading_pass=d.pass and l.status<>'receiving'
      where d.dispatched_at>=starts and d.dispatched_at<ends group by d.actor
  ), arrival as (
    select erbil_scanned_by as actor,count(distinct coalesce(packed_carton_id,id)) as n,max(erbil_scanned_at) as latest
      from public.cargo_parcels where erbil_scanned_at>=starts and erbil_scanned_at<ends group by erbil_scanned_by
  ), handed as (
    select delivered_by as actor,count(*) as n,max(delivered_at) as latest from public.cargo_load_items
      where delivered_at>=starts and delivered_at<ends group by delivered_by
  ), stats as (
    select s.full_name as name,coalesce(i.n,0) as labels,coalesce(v.n,0) as loaded,coalesce(t.n,0) as sent,
      coalesce(r.n,0) as received,coalesce(h.n,0) as delivered,coalesce(a.entries,0) as actions,coalesce(a.reviews,0) as reviews,
      greatest(i.latest,v.latest,t.latest,r.latest,h.latest,a.latest) as latest
    from public.staff s left join activity a on a.actor=s.id left join incoming i on i.actor=s.id
      left join loading v on v.actor=s.id left join sent t on t.actor=s.id left join arrival r on r.actor=s.id left join handed h on h.actor=s.id
    where (s.is_active and s.active is not false) or coalesce(a.actor,i.actor,v.actor,t.actor,r.actor,h.actor) is not null
  )
  select coalesce(jsonb_agg(to_jsonb(s) order by latest desc nulls last,name),'[]'),
    jsonb_build_object('labels',coalesce((select sum(n) from incoming),0),'loaded',coalesce((select sum(n) from loading),0),
      'sent',(select count(*) from public.cargo_loads where shipped_at>=starts and shipped_at<ends and status<>'receiving'),
      'received',(select count(distinct coalesce(packed_carton_id,id)) from public.cargo_parcels where erbil_scanned_at>=starts and erbil_scanned_at<ends),
      'delivered',coalesce((select sum(n) from handed),0),'reviews',coalesce((select sum(reviews) from activity),0),
      'actions',coalesce((select sum(entries) from activity),0))
    into staff_json,totals from stats s;
  select coalesce(jsonb_agg(to_jsonb(d) order by d.origin),'[]') into labels from (
    select l.origin,count(*) as incoming from public.cargo_parcels p join public.cargo_loads l on l.id=p.load_id
    where p.created_at>=starts and p.created_at<ends group by l.origin
  )d;
  select coalesce(jsonb_agg(jsonb_build_object('branch',branch,'currency',currency,'receipts',receipts,
    'out',disbursements,'expected',expected,'difference',difference,'stale',stale,'counted',counted)
    order by branch,currency),'[]') into drawers from public.gc_cash_snapshot(day_key);

  select coalesce(jsonb_object_agg(k.kind,k.n),'{}') into alerts from (
    select kind,count(*) n from public.gc_warehouse_flags group by kind
  ) k;
  select coalesce(sum(accounts),0) into late from public.gc_due_reminders;
  -- Today's four events are comparable counts of individual carrier parcels,
  -- even when several share one physical carton. Open queues are live counts.
  with events as (
    select l.origin,
      count(*) filter(where p.created_at>=starts and p.created_at<ends) as received,
      count(*) filter(where l.shipped_at>=starts and l.shipped_at<ends and l.status<>'receiving') as sent,
      count(*) filter(where p.erbil_scanned_at>=starts and p.erbil_scanned_at<ends) as arrived,
      count(*) filter(where p.delivered_at>=starts and p.delivered_at<ends) as delivered
    from public.cargo_parcels p join public.cargo_loads l on l.id=p.load_id
    where p.kind='carrier' and ((p.created_at>=starts and p.created_at<ends)
      or (l.shipped_at>=starts and l.shipped_at<ends and l.status<>'receiving')
      or (p.erbil_scanned_at>=starts and p.erbil_scanned_at<ends)
      or (p.delivered_at>=starts and p.delivered_at<ends))
    group by l.origin
  ), open_flags as (
    select origin,count(*) as flags from public.gc_warehouse_flags where origin is not null group by origin
  ), origins as (
    select 'dubai' as origin union select 'china' union select origin from events union select origin from open_flags
  ), rows as (
    select o.origin,coalesce(e.received,0) as received,coalesce(e.sent,0) as sent,
      coalesce(e.arrived,0) as arrived,coalesce(e.delivered,0) as delivered,coalesce(f.flags,0) as flags
    from origins o left join events e using(origin) left join open_flags f using(origin)
  ), local_legs as (
    select count(distinct s.id) filter(where s.sent_at>=starts and s.sent_at<ends) as sent,
      count(distinct s.id) filter(where m.result_id is null) as moving,
      count(distinct s.id) filter(where r.state='returned' and r.finished_at>=starts and r.finished_at<ends) as returned
    from public.gc_iraq_shipments s join public.gc_iraq_members m on m.shipment_id=s.id
      left join public.gc_iraq_results r on r.id=m.result_id
    where (s.sent_at>=starts and s.sent_at<ends) or m.result_id is null
      or (r.finished_at>=starts and r.finished_at<ends)
  ), queue as (
    select count(attention) as review, count(*) filter(where attention='unsent') as unsent,
      count(*) filter(where mode='hold') as held, count(*) filter(where next_arrived) as newer
    from public.gc_erbil_followup_v1
  )
  select jsonb_build_object(
    'routes',jsonb_agg(to_jsonb(x) order by case x.origin when 'dubai' then 1 when 'china' then 2 else 3 end,x.origin),
    'erbil',jsonb_build_object('received',sum(x.arrived),'delivered',sum(x.delivered),
      'dispatch',(select to_jsonb(d) from local_legs d),'queue',(select to_jsonb(q) from queue q)))
  into operations from rows x;
  return jsonb_build_object('state','active','operations',operations,'day',day_key,'checked_at',stamp,'totals',totals,'origin',labels,
    'cash',drawers,'unassigned',(select count(*) from public.ledger_cash_entries where branch is null or entry_date is null),
    'alerts',alerts,'reminders',late,'staff',staff_json);
end $$;
-- CREATE OR REPLACE preserves the existing owner-only session checks and grants.
revoke all on function private.gc_owner_day_v1() from public,anon,service_role;
grant execute on function private.gc_owner_day_v1() to authenticated;
