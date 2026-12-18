-- The portal uses verified directory membership. A tracking number, GC code or
-- phone is never sufficient to see a timeline or rate a delivery.
create table public.gc_delivery_ratings (
  id uuid primary key,
  customer_id uuid not null references public.customer_directory(id),
  customer_user_id uuid not null,
  source text not null check(source in ('shipment','cargo')),
  item_id uuid not null,
  reference text,
  score smallint not null check(score between 1 and 5),
  comment text check(length(trim(comment)) between 1 and 600),
  created_at timestamptz not null default now(),
  unique(customer_id,source,item_id)
);
create index gc_rating_owner on public.gc_delivery_ratings(customer_user_id,created_at desc);
create index gc_rating_recent on public.gc_delivery_ratings(created_at desc,id);
create index gc_rating_low on public.gc_delivery_ratings(created_at desc,id) where score<=2;
create table public.gc_rating_reviews(
  id uuid primary key,
  rating_id uuid not null unique references public.gc_delivery_ratings(id),
  staff_id uuid not null references public.staff(id),
  note text not null check(length(btrim(note)) between 3 and 300),
  created_at timestamptz not null default now()
);
create index gc_rating_reviewer on public.gc_rating_reviews(staff_id,created_at desc);
alter table public.gc_delivery_ratings enable row level security;
alter table public.gc_rating_reviews enable row level security;
revoke all on public.gc_delivery_ratings,public.gc_rating_reviews from public,anon,authenticated,service_role;
grant select,insert on public.gc_delivery_ratings,public.gc_rating_reviews to service_role;
create policy gc_ratings_backend on public.gc_delivery_ratings to service_role using(true) with check(true);
create policy gc_rating_reviews_backend on public.gc_rating_reviews to service_role using(true) with check(true);

create view public.gc_completed_targets with (security_invoker=true) as
select t.customer_id,t.customer_user_id,t.source,t.item_id,t.reference,
  case when t.source='cargo' then i.delivered_at else (
    select max(e.occurred_at) from public.shipment_tracking_events e where e.shipment_id=s.id::text
    and e.is_public and e.status_key in ('delivered','completed')) end as happened
from public.gc_customer_targets t
left join public.cargo_load_items i on t.source='cargo' and i.id=t.item_id
left join public.shipments s on t.source='shipment' and s.id=t.item_id
where i.delivered_at is not null or (s.id is not null and
  (lower(s.status) in ('delivered','completed') or lower(s.operational_status) in ('delivered','completed'))
  and lower(coalesce(s.operational_status,'')) not in ('cancelled','canceled','void','returned','archived'));
revoke all on public.gc_completed_targets from public,anon,authenticated;
grant select on public.gc_completed_targets to service_role;

create function public.gc_require_portal(p_actor uuid,p_customer uuid) returns void
language plpgsql stable security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.customer_directory d where d.id=p_customer and d.auth_user_id=p_actor and d.is_active)
    or exists(select 1 from public.customer_directory d where d.auth_user_id=p_actor and d.id<>p_customer)
    or exists(select 1 from public.staff where id=p_actor) then raise exception 'gc_forbidden'; end if;
end $$;

create function public.gc_give_rating(p_actor uuid,p_customer uuid,p_key uuid,p_source text,p_item uuid,p_score integer,p_comment text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare done public.gc_completed_targets; prior public.gc_delivery_ratings; msg text:=nullif(btrim(p_comment),'');
begin
  perform public.gc_require_portal(p_actor,p_customer);
  if p_key is null or p_source is null or p_source not in ('shipment','cargo') or p_item is null or
    p_score is null or p_score not between 1 and 5 or length(msg)>600 then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:rating:'||p_customer::text||p_source||p_item::text,0));
  select * into done from public.gc_completed_targets
    where source=p_source and item_id=p_item and customer_id=p_customer and customer_user_id=p_actor;
  if not found then raise exception 'gc_forbidden'; end if;
  select * into prior from public.gc_delivery_ratings where customer_id=p_customer and source=p_source and item_id=p_item;
  if found then
    if prior.customer_user_id=p_actor and prior.id=p_key and prior.score=p_score and prior.comment is not distinct from msg then return p_key; end if;
    raise exception 'gc_conflict';
  end if;
  insert into public.gc_delivery_ratings(id,customer_id,customer_user_id,source,item_id,reference,score,comment)
    values(p_key,p_customer,p_actor,p_source,p_item,done.reference,p_score,msg);
  return p_key;
end $$;

-- Events use the clock recorded by the source. Invoice and receipt dates
-- remain dates. Never publish internal notes, stop addresses or driver data.
create function public.gc_customer_activity(p_actor uuid,p_customer uuid,p_tab text,p_source text,p_item uuid,p_page integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  rows_json jsonb; statement_record jsonb; by_item boolean:=p_item is not null;
begin
  perform public.gc_require_portal(p_actor,p_customer);
  if p_tab is null or p_tab not in ('all','parcels','money','cases','ratings') or p_page is null or p_page not between 0 and 10000
    or (p_source is not null)<>by_item or (by_item and (p_source not in ('shipment','cargo','prealert') or p_tab='money'))
    then raise exception 'gc_invalid'; end if;
  if by_item and not exists(select 1 from public.gc_customer_targets where customer_id=p_customer and customer_user_id=p_actor
    and item_id=p_item and source=p_source) then raise exception 'gc_forbidden'; end if;
  if not by_item and p_tab in ('all','money') then
    statement_record:=public.gc_finance_document(p_actor,p_customer,'statement',null)->'record';
  end if;
  with mine as materialized (
    select t.item_id,t.source,t.reference,t.created_at from public.gc_customer_targets t
    where t.customer_id=p_customer and t.customer_user_id=p_actor and (not by_item or (t.source=p_source and t.item_id=p_item))
  ), activity as (
    select m.item_id,m.source,m.reference,m.created_at as stamp,'registered'::text as kind,null::int as score
    from mine m where p_tab in ('all','parcels')
    union all
    select m.item_id,m.source,m.reference,p.received_at,'received',null from mine m
      join public.cargo_prealerts p on p.id=m.item_id and m.source='prealert'
      where p_tab in ('all','parcels') and p.received_at is not null
    union all
    select m.item_id,m.source,m.reference,v.stamp,v.kind,null
      from mine m join public.cargo_load_items i on m.item_id=i.id and m.source='cargo'
      join public.cargo_loads l on l.id=i.load_id
      cross join lateral(values(l.shipped_at,'transit'),(i.erbil_arrived_at,'arrived')) v(stamp,kind)
      where p_tab in ('all','parcels') and v.stamp is not null
    union all
    select distinct m.item_id,m.source,m.reference,e.occurred_at,
      case e.status_key when 'received_origin' then 'received' when 'at_transit_hub' then 'hub' when 'in_transit' then 'transit'
        when 'out_for_delivery' then 'out' when 'arrived_erbil' then 'arrived' else e.status_key end,null::integer
      from mine m join public.shipment_tracking_events e on e.shipment_id=m.item_id::text and m.source='shipment'
      where p_tab in ('all','parcels') and e.is_public and e.occurred_at is not null and
        e.status_key in ('received','received_origin','at_transit_hub','in_transit','customs','arrived','arrived_erbil','out_for_delivery')
    union all
    select m.item_id,m.source,m.reference,d.happened,'delivered',r.score
      from mine m join public.gc_completed_targets d on d.source=m.source and d.item_id=m.item_id and d.customer_id=p_customer and d.customer_user_id=p_actor
      left join public.gc_delivery_ratings r on r.customer_id=p_customer and r.customer_user_id=p_actor and r.source=m.source and r.item_id=m.item_id
      where p_tab in ('all','parcels','ratings')
    union all
    select c.id,'case',c.case_no,x.created_at,x.status,null
      from public.gc_cases c join public.gc_case_changes x on x.case_id=c.id
      where p_tab in ('all','cases') and c.customer_user_id=p_actor and c.customer_id=p_customer and
        (not by_item or (c.source=p_source and c.item_id=p_item))
  ), money as (
    select v->>'id' id,'invoice'::text as kind,v->>'invoice_number' reference,v->'total' as amount,v->>'currency' as currency,(v->>'day')::date as day
      from jsonb_array_elements(statement_record->'invoices') v
    union all
    select v->>'id',v->>'kind',v->>'invoice_number',v->'amount',v->>'currency',(v->>'day')::date
      from jsonb_array_elements(statement_record->'payments') v where v->>'kind' in ('payment','refund','adjustment','chargeback')
    union all
    select v->>'id','cargo_payment',v->>'load_code',v->'amount',v->>'currency',(v->>'day')::date
      from jsonb_array_elements(statement_record->'cargo_payments') v
  ), combined as (
    select (a.stamp at time zone 'Asia/Baghdad')::date as day,a.stamp,a.item_id::text as stable_id,a.kind,
      jsonb_strip_nulls(jsonb_build_object('kind',a.kind,'at',a.stamp,'source',a.source,'reference',a.reference,
        'item',a.item_id,'score',a.score)) as entry from activity a
    union all
    select m.day,null,m.id,m.kind,jsonb_build_object('kind',m.kind,'source','money','reference',m.reference,
      'day',m.day,'amount',m.amount,'currency',m.currency) from money m
  )
  select coalesce(jsonb_agg(z.entry),'[]') into rows_json from (
    select entry from combined order by day desc nulls last,stamp desc nulls last,stable_id,kind limit 26 offset p_page*25) z;
  return jsonb_build_object('tab',p_tab,'page',p_page,'more',jsonb_array_length(rows_json)>25,'rows',rows_json-25);
end $$;

create function public.gc_rating_queue(p_actor uuid,p_view text,p_page integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare meta jsonb; rows_json jsonb;
begin
  if not exists(select 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin','customer_service','support'))
    then raise exception 'gc_forbidden'; end if;
  if p_view is null or p_view not in ('open','low','all') or p_page is null or p_page not between 0 and 10000 then raise exception 'gc_invalid'; end if;
  select jsonb_build_object('total',count(*),'average',round(avg(r.score),2),'low',count(*) filter(where r.score<=2 and a.id is null),
    'pending',count(*) filter(where a.id is null)) into meta
    from public.gc_delivery_ratings r left join public.gc_rating_reviews a on a.rating_id=r.id;
  select coalesce(jsonb_agg(to_jsonb(v)),'[]') into rows_json from (
    select r.id,r.source,r.reference,r.score,r.comment,r.created_at,
      case when d.auth_user_id=r.customer_user_id and d.is_active then d.gc_code end as gc_code,
      a.note,s.full_name as reviewer,a.created_at as reviewed_at
    from public.gc_delivery_ratings r join public.customer_directory d on d.id=r.customer_id
    left join public.gc_rating_reviews a on a.rating_id=r.id left join public.staff s on s.id=a.staff_id
    where p_view='all' or (a.id is null and (p_view='open' or r.score<=2))
    order by r.created_at desc,r.id limit 26 offset p_page*25) v;
  return jsonb_build_object('meta',meta,'rows',rows_json-25,'more',jsonb_array_length(rows_json)>25,'page',p_page,'view',p_view);
end $$;

create function public.gc_review_rating(p_actor uuid,p_key uuid,p_rating uuid,p_note text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare prior public.gc_rating_reviews;
begin
  if not exists(select 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin','customer_service','support'))
    then raise exception 'gc_forbidden'; end if;
  if p_rating is null or p_key is null or p_note is null or length(btrim(p_note)) not between 3 and 300 then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:check-rating:'||p_rating::text,0));
  select * into prior from public.gc_rating_reviews where rating_id=p_rating;
  if found then
    if prior.id=p_key and prior.staff_id=p_actor and prior.note=btrim(p_note) then return p_key; end if;
    raise exception 'gc_conflict';
  end if;
  insert into public.gc_rating_reviews(id,rating_id,staff_id,note) values(p_key,p_rating,p_actor,btrim(p_note));
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    select id,full_name,'rating.reviewed',p_rating::text,'{}' from public.staff where id=p_actor;
  return p_key;
end $$;
revoke all on function public.gc_require_portal(uuid,uuid),public.gc_give_rating(uuid,uuid,uuid,text,uuid,integer,text),
  public.gc_customer_activity(uuid,uuid,text,text,uuid,integer),public.gc_rating_queue(uuid,text,integer),
  public.gc_review_rating(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.gc_require_portal(uuid,uuid),public.gc_give_rating(uuid,uuid,uuid,text,uuid,integer,text),
  public.gc_customer_activity(uuid,uuid,text,text,uuid,integer),public.gc_rating_queue(uuid,text,integer),
  public.gc_review_rating(uuid,uuid,uuid,text) to service_role;
