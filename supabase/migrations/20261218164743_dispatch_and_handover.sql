-- Trips have one responsible driver and an ordered list of stops.
-- All changes require an explicit, authenticated action. Historical trips stay intact.
create table public.gc_trips(
  id uuid primary key,
  day date not null,
  route text not null check(length(trim(route)) between 2 and 100),
  driver uuid not null references public.staff(id),
  fingerprint bytea not null,
  planner uuid not null references public.staff(id),
  created_at timestamptz not null default now()
);
create index gc_trip_drivers on public.gc_trips(driver,day desc,id);
create index gc_trip_days on public.gc_trips(day desc,created_at desc);
create index gc_trip_planners on public.gc_trips(planner,created_at desc);
create table public.gc_trip_stops(
  id uuid primary key,
  trip_id uuid not null references public.gc_trips(id),
  position integer not null check(position>0),
  item_id uuid,
  shipment_id uuid,
  assignment_id uuid references public.delivery_assignments(id),
  reference text not null,
  gc_code text,
  destination text,
  customer_ref uuid,
  warehouse text,
  status text not null default 'assigned' check(status in ('assigned','out','delayed','returned','delivered','cancelled')),
  revision int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(trip_id,position),
  check((item_id is null)<>(shipment_id is null))
);
create index gc_trip_assignments on public.gc_trip_stops(assignment_id) where assignment_id is not null;
create unique index gc_trip_active_item on public.gc_trip_stops(item_id) where item_id is not null and status in ('assigned','out','delayed');
create unique index gc_trip_active_shipment on public.gc_trip_stops(shipment_id) where shipment_id is not null and status in ('assigned','out','delayed');
create table public.gc_trip_events(
  id uuid primary key,
  trip_id uuid not null references public.gc_trips(id),
  stop_id uuid references public.gc_trip_stops(id),
  actor uuid not null references public.staff(id),
  kind text not null check(kind in ('out','delayed','returned','delivered','cancelled','position','cost')),
  fingerprint bytea not null,
  reason text check(length(trim(reason)) between 3 and 300),
  receiver text check(length(trim(receiver)) between 2 and 100),
  signature uuid unique references public.gc_evidence_intents(id),
  photo uuid unique references public.gc_evidence_intents(id),
  latitude numeric(9,6),
  longitude numeric(9,6),
  accuracy numeric(10,2),
  observed_at timestamptz,
  cost_request uuid unique references public.gc_finance_requests(id),
  created_at timestamptz not null default clock_timestamp(),
  check((kind in ('position','cost'))=(stop_id is null)),
  check((kind='cost')=(cost_request is not null)),
  check((kind='position')=(observed_at is not null and latitude is not null and longitude is not null and accuracy is not null)),
  check(kind not in ('delayed','returned','cancelled') or reason is not null),
  check(kind<>'delivered' or (receiver is not null and (signature is not null or photo is not null)))
);
create index gc_trip_updates on public.gc_trip_events(trip_id,created_at desc);
create index gc_trip_last_position on public.gc_trip_events(trip_id,observed_at desc) where kind='position';
create index gc_trip_stop_updates on public.gc_trip_events(stop_id,created_at desc);
create index gc_trip_actor on public.gc_trip_events(actor,created_at desc);
alter table public.gc_trips enable row level security;
alter table public.gc_trip_stops enable row level security;
alter table public.gc_trip_events enable row level security;
revoke all on public.gc_trips,public.gc_trip_stops,public.gc_trip_events from public,anon,authenticated,service_role;
grant select on public.gc_trips,public.gc_trip_stops,public.gc_trip_events to service_role;
create policy gc_trips_backend on public.gc_trips for select to service_role using(true);
create policy gc_stops_backend on public.gc_trip_stops for select to service_role using(true);
create policy gc_trip_events_backend on public.gc_trip_events for select to service_role using(true);

-- A stop may also be completed by the existing warehouse or shipment flow.
-- Resolve the actual status on every read without writing to historical data.
create view public.gc_trip_sources with (security_invoker=true) as
  select 'cargo'::text as kind, i.id, l.load_code as reference, i.gc_code, i.directory_customer_id as customer_ref,
    l.origin as warehouse, i.boxes::integer boxes, i.item_type as goods, i.erbil_arrived_at as ready_at,
    i.delivered_at is not null as complete,
    (i.erbil_arrived_at is not null and i.delivered_at is null and l.status<>'closed') is true as ready
  from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
  union all
  select 'shipment',s.id,coalesce(nullif(s.tracking_number,''),nullif(s.tracking_id,''),s.id::text),s.customer_gc_code,
    s.directory_customer_id,s.origin_key,s.carton_count,s.cargo_type,coalesce(s.tracking_updated_at,s.created_at at time zone 'Asia/Baghdad'),
    coalesce(s.operational_status='delivered' or s.status='delivered',false) or
      exists(select 1 from public.delivery_proofs p where p.shipment_id=s.id::text),
    (s.archived_at is null and coalesce(nullif(s.operational_status,''),s.status)='out_for_delivery'
      and coalesce(s.status,'') not in ('archived','cancelled','on_hold','delivered')
      and not exists(select 1 from public.delivery_proofs p where p.shipment_id=s.id::text)) is true
  from public.shipments s;

create view public.gc_live_stops with (security_invoker=true) as
select t.*,s.kind,
  case when s.customer_ref is not distinct from t.customer_ref and s.gc_code is not distinct from t.gc_code then s.goods end as goods,
  case when s.customer_ref is not distinct from t.customer_ref and s.gc_code is not distinct from t.gc_code then s.boxes end as boxes,
  case when t.status in ('returned','cancelled','delivered') then t.status
       when s.complete then 'completed_elsewhere'
       else t.status end as state,
  (s.ready and s.gc_code is not distinct from t.gc_code and s.customer_ref is not distinct from t.customer_ref
    and s.reference=t.reference and (t.shipment_id is null or (a.status in ('assigned','accepted','picked_up','out_for_delivery')
      and a.assigned_staff_id=r.driver and a.shipment_id=t.shipment_id::text))) is true as eligible
from public.gc_trip_stops t join public.gc_trips r on r.id=t.trip_id
left join public.gc_trip_sources s on s.id=coalesce(t.item_id,t.shipment_id)
  and s.kind=case when t.item_id is null then 'shipment' else 'cargo' end
left join public.delivery_assignments a on a.id=t.assignment_id;
revoke all on public.gc_trip_sources,public.gc_live_stops from public,anon,authenticated,service_role;

create function public.gc_trip_access(p_actor uuid,p_trip uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare boss boolean;
begin
  select role in ('super_admin','admin') into boss from public.staff
    where id=p_actor and is_active and role in ('super_admin','admin','driver','delivery');
  if boss is null or (p_trip is not null and not exists(
    select 1 from public.gc_trips t where t.id=p_trip and (boss or t.driver=p_actor)))
  then raise exception 'gc_forbidden'; end if;
  return boss;
end $$;

create function public.gc_plan_trip(p_actor uuid,p_key uuid,p_day date,p_driver uuid,p_route text,p_stops jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  today date:=(now() at time zone 'Asia/Baghdad')::date;
  label text:=btrim(p_route); prior public.gc_trips; fp bytea; row_data record; src record;
  link uuid; destination text; source_id uuid;
begin
  if not public.gc_trip_access(p_actor,null) then raise exception 'gc_forbidden'; end if;
  if p_key is null or p_day is null or label is null or length(label) not between 2 and 100 or p_driver is null
    or jsonb_typeof(p_stops) is distinct from 'array' or jsonb_array_length(p_stops) not between 1 and 40
    then raise exception 'gc_invalid'; end if;
  fp:=sha256(convert_to(jsonb_build_array(p_actor,p_day,p_driver,label,p_stops)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended('gc:trip:'||p_key::text,0));
  select * into prior from public.gc_trips where id=p_key;
  if found then
    if prior.fingerprint=fp then return p_key; end if;
    raise exception 'gc_conflict';
  end if;
  if p_day<today or p_day>today+90 then raise exception 'gc_invalid'; end if;
  perform 1 from public.staff where id=p_driver and is_active and role in ('delivery','driver') for share;
  if not found then raise exception 'gc_invalid'; end if;
  insert into public.gc_trips(id,day,driver,planner,route,fingerprint) values(p_key,p_day,p_driver,p_actor,label,fp);
  -- Take the source locks in stable order even if planners choose opposite routes.
  for row_data in select value v,ordinality pos from jsonb_array_elements(p_stops) with ordinality order by value->>'kind',value->>'id'
  loop
    source_id:=(row_data.v->>'id')::uuid; destination:=nullif(trim(row_data.v->>'destination'),''); link:=null;
    if source_id is null or length(destination)>120 then raise exception 'gc_invalid'; end if;
    if row_data.v->>'kind'='cargo' then
      perform 1 from public.cargo_load_items where id=source_id for update;
    elsif row_data.v->>'kind'='shipment' then
      perform 1 from public.shipments where id=source_id for update;
      if exists(select 1 from public.delivery_assignments where shipment_id=source_id::text and status <>'cancelled')
        then raise exception 'gc_conflict'; end if;
    else raise exception 'gc_invalid'; end if;
    select * into src from public.gc_trip_sources where kind=row_data.v->>'kind' and id=source_id and ready;
    if not found or src.reference is null or (row_data.v->>'code') is distinct from src.gc_code
      or (row_data.v->>'reference') is distinct from src.reference then raise exception 'gc_conflict'; end if;
    if src.kind='shipment' then
      link:=gen_random_uuid();
      insert into public.delivery_assignments(id,shipment_id,assigned_staff_id,status) values(link,source_id::text,p_driver,'assigned');
    end if;
    insert into public.gc_trip_stops(id,trip_id,position,item_id,shipment_id,assignment_id,reference,gc_code,customer_ref,destination,warehouse)
      values(gen_random_uuid(),p_key,row_data.pos,case when src.kind='cargo' then source_id end,
        case when src.kind='shipment' then source_id end,link,src.reference,src.gc_code,src.customer_ref,destination,src.warehouse);
  end loop;
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    select id,full_name,'trip.planned',p_key::text,jsonb_build_object('stops',jsonb_array_length(p_stops))::text from public.staff where id=p_actor;
  return p_key;
end $$;

-- The Edge function asks for permission before accepting an image. The writer
-- locks and checks again to handle a simultaneous handover or cancellation.
create function public.gc_trip_check(p_actor uuid,p_key uuid,p_trip uuid,p_kind text,p_stop uuid,p_revision int,p_fields jsonb)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare boss boolean:=public.gc_trip_access(p_actor,p_trip); row_data record; prior public.gc_trip_events;
  reason text:=nullif(btrim(p_fields->>'reason'),''); receiver text:=nullif(btrim(p_fields->>'receiver'),'');
  photo uuid:=(p_fields->>'photo')::uuid; signature uuid:=(p_fields->>'signature')::uuid;
begin
  if p_trip is null or p_key is null or p_kind is null or jsonb_typeof(p_fields) is distinct from 'object'
    or p_kind not in ('position','cost','out','delayed','returned','delivered','cancelled')
    then raise exception 'gc_invalid'; end if;
  select * into prior from public.gc_trip_events where id=p_key;
  if found then
    if prior.fingerprint=sha256(convert_to(jsonb_build_array(p_actor,p_trip,p_kind,p_stop,p_revision,p_fields)::text,'UTF8')) then return true; end if;
    raise exception 'gc_conflict';
  end if;
  if (p_kind='cost' or p_kind='cancelled') and not boss then raise exception 'gc_forbidden'; end if;
  if boss and p_kind in ('position','delivered','out') then raise exception 'gc_forbidden'; end if;
  if p_kind<>'cost' and p_kind<>'cancelled' and
    (select day from public.gc_trips where id=p_trip)>(now() at time zone 'Asia/Baghdad')::date then raise exception 'gc_invalid'; end if;
  if p_kind in ('position','cost') then
    if p_stop is not null or p_revision is not null or photo is not null or signature is not null
      or reason is not null or receiver is not null then raise exception 'gc_invalid'; end if;
    if p_kind='position' and not exists(select 1 from public.gc_live_stops where trip_id=p_trip and state in ('out','delayed') and eligible)
      then raise exception 'gc_conflict'; end if;
    return false;
  end if;
  select * into row_data from public.gc_live_stops where id=p_stop and trip_id=p_trip;
  if not found or row_data.revision is distinct from p_revision or row_data.state not in ('assigned','out','delayed')
    or (not row_data.eligible and p_kind<>'cancelled') or (p_kind='out' and row_data.state='out')
    or (p_kind='delivered' and row_data.state not in ('out','delayed'))
    or (p_kind='delayed' and row_data.state<>'out')
    or (p_kind='returned' and row_data.state='assigned')
    then raise exception 'gc_conflict'; end if;
  if (p_kind in ('delayed','returned','cancelled'))<>(reason is not null) or length(reason) not between 3 and 300
    or (p_kind='delivered')<>(receiver is not null) or length(receiver) not between 2 and 100
    or (p_kind='delivered' and photo is null and (signature is null or row_data.item_id is not null))
    or (signature is not null and (p_kind<>'delivered' or signature=p_key))
    or (photo is not null and (p_kind not in ('delivered','returned') or photo<>p_key))
    then raise exception 'gc_invalid'; end if;
  if p_kind='delivered' and row_data.item_id is not null and exists(
    select 1 from public.cargo_parcels p where p.item_id=row_data.item_id and
      (select e.kind from public.gc_stock_events e where e.depot='hawler' and e.parcel_id=p.id and e.kind<>'move'
        order by e.created_at desc,e.id limit 1) in ('damage','hold')) then raise exception 'gc_blocked'; end if;
  return false;
end $$;

create function public.gc_trip_update(p_actor uuid,p_key uuid,p_trip uuid,p_kind text,p_stop uuid,p_revision int,p_fields jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  trip public.gc_trips; leg public.gc_trip_stops; actor_name text; driver_name text;
  reason text:=nullif(btrim(p_fields->>'reason'),''); receiver text:=nullif(btrim(p_fields->>'receiver'),'');
  photo uuid:=(p_fields->>'photo')::uuid; signature uuid:=(p_fields->>'signature')::uuid;
  proof_path text; cost_request uuid; lat numeric; lng numeric; acc numeric; observed timestamptz;
  parcel uuid; v_proof uuid; latest timestamptz;
begin
  perform public.gc_trip_access(p_actor,p_trip);
  select * into trip from public.gc_trips where id=p_trip for update;
  if not found then raise exception 'gc_forbidden'; end if;
  select full_name into actor_name from public.staff where id=p_actor and is_active for share;
  if not found then raise exception 'gc_forbidden'; end if;
  if p_stop is not null then
    select * into leg from public.gc_trip_stops where id=p_stop and trip_id=p_trip for update;
    if not found then raise exception 'gc_conflict'; end if;
    if leg.item_id is not null then
      perform 1 from public.cargo_load_items where id=leg.item_id for update;
    else
      perform 1 from public.shipments where id=leg.shipment_id for update;
      perform 1 from public.delivery_assignments where shipment_id=leg.shipment_id::text order by id for update;
    end if;
  end if;
  if public.gc_trip_check(p_actor,p_key,p_trip,p_kind,p_stop,p_revision,p_fields) then return p_key; end if;
  select full_name into driver_name from public.staff where id=trip.driver;
  if photo is not null then
    select path into proof_path from public.gc_evidence_intents where id=photo and actor=p_actor and subject=p_stop
      and purpose=case when p_kind='returned' then 'returned' else 'delivery' end;
    if not found then raise exception 'gc_invalid'; end if;
  end if;
  if signature is not null and not exists(select 1 from public.gc_evidence_intents
    where id=signature and actor=p_actor and subject=p_stop and purpose='signature') then raise exception 'gc_invalid'; end if;
  if p_kind='position' then
    lat:=(p_fields->>'lat')::numeric; lng:=(p_fields->>'lng')::numeric; acc:=(p_fields->>'accuracy')::numeric;
    observed:=(p_fields->>'at')::timestamptz;
    if lat is null or lng is null or acc is null or observed is null or abs(lat)>90 or abs(lng)>180 or acc<=0 or acc>5000
      or observed not between now()-interval '3 minutes' and now()+interval '30 seconds'
      then raise exception 'gc_invalid'; end if;
    select max(observed_at) into latest from public.gc_trip_events where trip_id=p_trip and kind='position';
    if observed<=latest then raise exception 'gc_conflict'; end if;
    if observed<latest+interval '15 seconds' then raise exception 'gc_rate_limit'; end if;
  elsif p_kind='cost' then
    if (p_fields->>'day')::date<trip.day or length(btrim(p_fields->>'description')) not between 2 and 120
      then raise exception 'gc_invalid'; end if;
    cost_request:=public.gc_submit_review(p_actor,p_key,'company',null,null,null,(p_fields->>'day')::date,
      'hawler',left(trip.route,48)||' · '||btrim(p_fields->>'description'),(p_fields->>'amount')::numeric,
      p_fields->>'currency',null,p_fields->>'evidence',null);
  else
    if p_kind='delivered' and leg.item_id is not null then
      -- Do not release an item flagged for inspection at the Erbil warehouse.
      for parcel in select id from public.cargo_parcels where item_id=leg.item_id order by id loop
        perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||parcel::text,0));
        if (select kind from public.gc_stock_events where depot='hawler' and parcel_id=parcel and kind<>'move'
          order by created_at desc,id limit 1) in ('damage','hold') then raise exception 'gc_blocked'; end if;
      end loop;
      perform 1 from public.cargo_deliver_v1(array[leg.item_id],p_actor,driver_name,receiver,
        jsonb_build_array(jsonb_build_object('path',proof_path,'at',now())));
      if not found then raise exception 'gc_conflict'; end if;
      insert into public.customer_notifications(customer_user_id,kind,event_key,title,body,action_url)
      select c.auth_user_id,'cargo_delivered','cargo:'||leg.item_id::text||':delivered','کاڵاکانت گەیەندران',leg.reference,'/#cargo'
        from public.customer_directory c where c.id=leg.customer_ref and c.is_active and c.auth_user_id is not null
        on conflict (customer_user_id,event_key) do nothing;
    elsif p_kind='delivered' then
      if exists(select 1 from public.delivery_assignments where shipment_id=leg.shipment_id::text
        and id<>leg.assignment_id and status not in ('delivered','cancelled'))
        then raise exception 'gc_conflict'; end if;
      -- The installed proof trigger updates the original shipment and its
      -- tracking timeline. Never copy coordinates or signatures into it.
      v_proof:=gen_random_uuid();
      insert into public.delivery_proofs(id,shipment_id,receiver_name,created_by,delivered_at)
        values(v_proof,leg.shipment_id::text,receiver,p_actor,now());
      if not exists(select 1 from public.delivery_assignments a where a.id=leg.assignment_id and a.status='delivered' and a.proof_id=v_proof)
        or not exists(select 1 from public.shipments s where s.id=leg.shipment_id and s.operational_status='delivered')
        then raise exception 'gc_conflict'; end if;
    elsif leg.assignment_id is not null then
      update public.delivery_assignments set
        status=case p_kind when 'out' then 'out_for_delivery' when 'returned' then 'cancelled'
          when 'cancelled' then 'cancelled' else status end,
        route_started_at=case when p_kind='out' then coalesce(route_started_at,now()) else route_started_at end, updated_at=now()
      where id=leg.assignment_id and shipment_id=leg.shipment_id::text and assigned_staff_id=trip.driver
        and status in ('assigned','accepted','picked_up','out_for_delivery');
      if not found and p_kind<>'cancelled' then raise exception 'gc_conflict'; end if;
    end if;
    update public.gc_trip_stops set status=p_kind,updated_at=now(),revision=revision+1 where id=p_stop;
  end if;
  insert into public.gc_trip_events(id,trip_id,stop_id,actor,kind,reason,receiver,photo,signature,latitude,longitude,accuracy,observed_at,cost_request,fingerprint)
    values(p_key,p_trip,p_stop,p_actor,p_kind,reason,receiver,photo,signature,round(lat,4),round(lng,4),acc,observed,cost_request,
      sha256(convert_to(jsonb_build_array(p_actor,p_trip,p_kind,p_stop,p_revision,p_fields)::text,'UTF8')));
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(p_actor,actor_name,'trip.'||p_kind,p_trip::text,jsonb_build_object('event',p_key,'stop',p_stop)::text);
  return p_key;
end $$;

-- Drivers receive their own work only. Financial approvals, the driver
-- directory, the planning queue and overall performance stay with managers.
create function public.gc_trip_board(p_actor uuid,p_tab text,p_trip uuid,p_day date,p_driver uuid,p_filter text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  boss boolean:=public.gc_trip_access(p_actor,p_trip); drivers jsonb:='[]'; rows_json jsonb:='[]'; meta jsonb:='{}';
  today date:=(now() at time zone 'Asia/Baghdad')::date; q text:=lower(nullif(btrim(p_filter),''));
  page_size int:=30;
begin
  if p_tab is null or p_tab not in ('active','all','delayed','plan','detail','times') or p_page is null or p_page not between 0 and 10000
    or (p_tab='detail')<>(p_trip is not null) or length(q)>100 then raise exception 'gc_invalid'; end if;
  if not boss and (p_tab in ('plan','times') or p_driver is not null) then raise exception 'gc_forbidden'; end if;
  if boss and p_tab not in ('detail','times') then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',full_name) order by full_name,id),'[]') into drivers
      from public.staff where role in ('driver','delivery') and is_active;
  end if;
  if p_tab='plan' then
    select coalesce(jsonb_agg(to_jsonb(z)),'[]') into rows_json from (
      select s.kind,s.id,s.reference,s.gc_code,s.warehouse,s.goods,s.boxes,s.ready_at
      from public.gc_trip_sources s where s.ready and s.reference is not null
        and (q is null or strpos(lower(s.reference),q)>0 or strpos(lower(s.gc_code),q)>0)
        and not exists(select 1 from public.gc_trip_stops a where a.status in ('assigned','out','delayed') and
         ((s.kind='cargo' and a.item_id=s.id) or (s.kind='shipment' and a.shipment_id=s.id)))
        and (s.kind<>'shipment' or not exists(select 1 from public.delivery_assignments a
          where a.shipment_id=s.id::text and a.status <>'cancelled'))
        order by s.ready_at,s.kind,s.id limit page_size+1 offset page_size*p_page) z;
  elsif p_tab='detail' then
    select jsonb_build_object('id',r.id,'route',r.route,'day',r.day,'driver',d.full_name,
      'position',(select jsonb_build_object('lat',e.latitude,'lng',e.longitude,'at',e.observed_at,'accuracy',e.accuracy)
        from public.gc_trip_events e where e.trip_id=r.id and e.kind='position' and e.observed_at>=now()-interval '24 hours'
        order by e.observed_at desc limit 1),
      'costs',case when boss then (select coalesce(jsonb_agg(jsonb_build_object('amount',f.amount,'currency',f.currency,
        'description',f.description,'day',f.business_day,'approved',a.approved) order by e.created_at desc),'[]')
        from public.gc_trip_events e join public.gc_finance_requests f on f.id=e.cost_request
        left join public.gc_finance_decisions a on a.request_id=f.id where e.trip_id=r.id) end)
      into meta from public.gc_trips r join public.staff d on d.id=r.driver where r.id=p_trip;
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'position',s.position,'destination',s.destination,
      'kind',coalesce(s.kind,case when s.item_id is null then 'shipment' else 'cargo' end),
      'reference',s.reference,'gc_code',s.gc_code,'warehouse',s.warehouse,'goods',s.goods,'boxes',s.boxes,
      'status',s.state,'revision',s.revision,'eligible',s.eligible,'events',(
        select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'at',e.created_at,'reason',e.reason,
          'receiver',e.receiver,'photo',e.photo is not null,'signature',e.signature is not null) order by e.created_at desc),'[]')
        from public.gc_trip_events e where e.stop_id=s.id)) order by s.position),'[]')
        into rows_json from public.gc_live_stops s where s.trip_id=p_trip;
    page_size:=40;
  elsif p_tab='times' then
    -- Include incomplete trips as a separate count, never as zero-duration trips.
    select coalesce(jsonb_agg(to_jsonb(z)),'[]') into rows_json from (
      select origin,mode,count(*) as total,
        count(*) filter(where arrived_at>=shipped_at) as arrived,
        count(*) filter(where arrived_at is null) as in_transit,
        count(*) filter(where arrived_at<shipped_at) as invalid,
        round(avg(extract(epoch from arrived_at-shipped_at)/86400) filter(where arrived_at>=shipped_at),2) as days
      from public.cargo_loads where shipped_at is not null
        and (p_day is null or (shipped_at at time zone 'Asia/Baghdad')::date between p_day-29 and p_day)
      group by origin,mode order by origin,mode limit page_size+1 offset page_size*p_page) z;
  else
    select coalesce(jsonb_agg(to_jsonb(z)),'[]') into rows_json from (
      select r.id,r.day,r.route,d.full_name as driver,count(*) as total,
        count(*) filter(where s.state in ('assigned','out','delayed')) as pending,
        count(*) filter(where s.state in ('delivered','completed_elsewhere')) as delivered,
        count(*) filter(where s.state='delayed') as delayed,count(*) filter(where s.state='returned') as returned,
        count(*) filter(where s.state='cancelled') as cancelled
      from public.gc_trips r join public.staff d on d.id=r.driver join public.gc_live_stops s on s.trip_id=r.id
      where (boss or r.driver=p_actor) and (p_driver is null or r.driver=p_driver) and (p_day is null or r.day=p_day)
      group by r.id,d.full_name
      having p_tab='all' or (p_tab='active' and bool_or(s.state in ('assigned','out','delayed')))
        or (p_tab='delayed' and bool_or(s.state='delayed' or (r.day<today and s.state in ('assigned','out'))))
      order by r.day desc,r.created_at desc,r.id limit page_size+1 offset page_size*p_page) z;
  end if;
  return jsonb_build_object('tab',p_tab,'today',today,'boss',boss,'drivers',drivers,'meta',meta,'rows',rows_json-page_size,
    'page',p_page,'more',jsonb_array_length(rows_json)>page_size);
end $$;

create function public.gc_trip_file(p_actor uuid,p_trip uuid,p_event uuid,p_signature boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.gc_trip_events;
begin
  perform public.gc_trip_access(p_actor,p_trip);
  select * into e from public.gc_trip_events where id=p_event and trip_id=p_trip and stop_id is not null;
  if not found or (case when p_signature then e.signature else e.photo end) is null then raise exception 'gc_forbidden'; end if;
  return jsonb_build_object('id',case when p_signature then e.signature else e.photo end,'subject',e.stop_id,
    'purpose',case when p_signature then 'signature' when e.kind='returned' then 'returned' else 'delivery' end);
end $$;

revoke all on function public.gc_trip_access(uuid,uuid),public.gc_plan_trip(uuid,uuid,date,uuid,text,jsonb),
  public.gc_trip_check(uuid,uuid,uuid,text,uuid,integer,jsonb),public.gc_trip_update(uuid,uuid,uuid,text,uuid,integer,jsonb),
  public.gc_trip_board(uuid,text,uuid,date,uuid,text,integer),public.gc_trip_file(uuid,uuid,uuid,boolean)
from public,anon,authenticated,service_role;
grant execute on function public.gc_plan_trip(uuid,uuid,date,uuid,text,jsonb),
  public.gc_trip_check(uuid,uuid,uuid,text,uuid,integer,jsonb),public.gc_trip_update(uuid,uuid,uuid,text,uuid,integer,jsonb),
  public.gc_trip_board(uuid,text,uuid,date,uuid,text,integer),public.gc_trip_file(uuid,uuid,uuid,boolean) to service_role;
