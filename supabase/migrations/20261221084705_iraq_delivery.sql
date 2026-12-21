
-- Do not count an external consignment as physical stock. Returned units reappear.
create or replace view public.gc_in_depot with (security_invoker=true) as
select p.id as parcel_id,p.tracking_number as tracking,p.kind,coalesce(p.gc_code,i.gc_code) as gc_code,
  p.load_id,l.load_code,l.origin,l.mode,
  case when p.erbil_scanned_at is not null or i.erbil_arrived_at is not null then 'hawler' else l.origin end as depot,
  coalesce((coalesce(p.erbil_scanned_at,i.erbil_arrived_at) at time zone 'Asia/Baghdad')::date,
    p.received_on,(p.created_at at time zone 'Asia/Baghdad')::date) as received
from public.cargo_parcels p join public.cargo_loads l on l.id=p.load_id
join public.cargo_load_items i on i.id=p.item_id and i.load_id=p.load_id
where p.packed_carton_id is null and p.delivered_at is null and i.delivered_at is null and l.status<>'closed'
  and not exists(select 1 from public.gc_iraq_members m where m.item_id=p.item_id and m.result_id is null)
  and (l.status='receiving' or p.erbil_scanned_at is not null or i.erbil_arrived_at is not null)
union all
select b.id,b.code,'sticker'::text,b.gc_code,b.load_id,l.load_code,l.origin,l.mode,
  case when b.erbil_scanned_at is not null then 'hawler' else l.origin end,
  (coalesce(b.erbil_scanned_at,b.sealed_at) at time zone 'Asia/Baghdad')::date
from public.cargo_packed_cartons b join public.cargo_loads l on l.id=b.load_id
where b.reopened_at is null and l.status<>'closed' and (l.status='receiving' or b.erbil_scanned_at is not null)
  and exists(select 1 from public.cargo_parcels p join public.cargo_load_items i on i.id=p.item_id
    where p.packed_carton_id=b.id and p.delivered_at is null and i.delivered_at is null
      and not exists(select 1 from public.gc_iraq_members m where m.item_id=i.id and m.result_id is null));

-- Use the existing assignment/ready gates for choices, trips and even legacy delivery.
-- Only the final checked receipt below temporarily restores eligibility for its own order.
create or replace view public.gc_erbil_batches_v1 with (security_invoker=true) as
with entries as (
  select i.id,i.directory_customer_id as customer_id,i.load_id,l.load_code,l.origin,
    i.customer_label,i.gc_code,i.item_type,i.pieces,
    i.expected-i.shared as expected,i.scanned-i.shared_scanned as scanned,
    least(i.erbil_arrived_at,first_scan.at) as present_at,
    not coalesce(transit.away,false) and i.erbil_arrived_at is not null and i.pending_packed=0
      and (i.registered=0 or i.scanned=i.expected)
      -- A returned order cannot be reused, including via a driver trip or direct handover.
      and not exists (select 1 from public.gc_iraq_members h join public.gc_iraq_shipments s on s.id=h.shipment_id
        join public.gc_iraq_results f on f.id=h.result_id
        where h.item_id=i.id and s.request_id=r.request_id and f.state='returned') as ready,
    coalesce(transit.away,false) or exists(select 1 from public.gc_trip_stops t where t.item_id=i.id and t.status in ('assigned','out','delayed')) as assigned,
    r.request_id,r.mode,r.city,r.created_at
  from public.gc_erbil_receipt_lines i join public.cargo_loads l on l.id=i.load_id and l.status='arrived'
  left join public.gc_erbil_current_v1 r on r.item_id=i.id and r.load_id=i.load_id
  left join lateral (
    select nullif(current_setting('gc.iraq_receipt',true),'') is distinct from m.shipment_id::text as away
    from public.gc_iraq_members m where m.item_id=i.id and m.result_id is null
  ) transit on true
  left join lateral (select min(p.erbil_scanned_at) as at from public.cargo_parcels p
    where p.item_id=i.id and p.load_id=i.load_id and p.erbil_scanned_at is not null) first_scan on true
  where i.delivered_at is null
)
select e.load_id,e.customer_id,e.load_code,e.origin,
  (array_agg(e.id order by e.id))[1] as item_id,array_agg(e.id order by e.id) as items,
  max(e.gc_code) as gc_code,max(e.customer_label) as customer_label,
  count(*)::int as lines,sum(e.expected) as expected,sum(e.scanned) as scanned,sum(coalesce(e.pieces,0)) as pieces,
  min(e.present_at) as present_at,bool_and(e.ready) as ready,bool_or(e.assigned) as assigned,
  case when count(distinct e.request_id)=1 and count(e.request_id)=count(*) then (array_agg(e.request_id))[1] end as request_id,
  coalesce(bool_or(e.mode='hold'),false) as held,
  min(e.created_at) filter(where e.mode='hold') as held_at,
  string_agg(distinct e.item_type,', ' order by e.item_type) as goods,
  encode(sha256(convert_to(jsonb_agg(jsonb_build_array(e.id,e.load_id,e.customer_id,e.gc_code,e.customer_label,e.item_type,
    e.pieces,e.expected,e.scanned,e.ready,e.assigned,e.request_id) order by e.id)::text,'UTF8')),'hex') as version
from entries e
group by e.load_id,e.customer_id,e.load_code,e.origin,case when e.customer_id is null then e.id end
having bool_or(e.present_at is not null);
-- The dispatch must cover the exact undelivered goods the operator reviewed.
-- A PIN is only required at the recipient, never when giving goods to the carrier.
create function public.gc_iraq_manifest_v1(p_request uuid,p_shipment uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 with lines as (
   select i.id as item,i.item_type as goods,l.load_code as code,i.load_id,b.version,
     (case when p_shipment is null then b.ready and not b.assigned and m.item_id is null
       else m.shipment_id=p_shipment and m.result_id is null end) is true as eligible,
     exists(select 1 from public.gc_receipt_codes t where t.item_id=i.id and t.cancelled_at is null and t.verified_at is null) as protected
   from public.gc_erbil_current_v1 c join public.cargo_load_items i on i.id=c.item_id and i.load_id=c.load_id
   join public.cargo_loads l on l.id=i.load_id
   left join public.gc_erbil_batches_v1 b on b.load_id=i.load_id and i.id=any(b.items) and b.request_id=c.request_id
   left join public.gc_iraq_members m on m.item_id=i.id and m.result_id is null
   where c.request_id=p_request and c.mode='forward' and i.delivered_at is null
 )
 select jsonb_build_object('ready',coalesce(bool_and(eligible),false) and count(*) between 1 and 200,
   'lines',coalesce(jsonb_agg(jsonb_build_object('item',item,'goods',goods,'load',code,'protected',protected) order by item),'[]'),
   'version',encode(sha256(convert_to(jsonb_build_array(p_request,p_shipment,
     jsonb_agg(jsonb_build_array(item,load_id,version,eligible,protected) order by item))::text,'UTF8')),'hex'))
 from lines
$$;

-- Validate before accepting a photograph. Repeat all checks under row locks
-- when committing. The event ID doubles as the only permitted evidence ID.
create function public.gc_iraq_event_v1(p_actor uuid,p_key uuid,p_request uuid,p_shipment uuid,p_action text,
  p_version text,p_carrier text,p_tracking text,p_note text,p_pin_item uuid,p_pin text,p_commit boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  payload bytea; prior bytea; consignment public.gc_iraq_shipments; manifest jsonb; parcel uuid;
  evidence text; ids uuid[]; selected uuid[]; requests jsonb; prev text; result jsonb; customer uuid;
  sent boolean:=p_action='send'; delivered boolean:=p_action='delivered'; now_at timestamptz:=clock_timestamp();
begin
  if public.gc_erbil_staff_v1(p_actor) is not true then raise exception 'gc_forbidden';end if;
  if p_key is null or p_request is null or p_commit is null or p_action is null
    or p_action not in ('send','delivered','returned') or p_version is null or p_version!~'^[a-f0-9]{64}$'
    or (sent and (p_shipment is not null or p_carrier is null or length(btrim(p_carrier)) not between 2 and 80
        or p_carrier~'[[:cntrl:]]' or p_tracking is null or p_tracking!~'^[A-Z0-9][A-Z0-9._/-]{2,63}$' or p_note is not null))
    or (not sent and (p_shipment is null or p_tracking is not null or p_carrier is not null
        or p_note is null or length(btrim(p_note)) not between 2 and 120 or p_note~'[[:cntrl:]]'))
    or (p_pin is null)<>(p_pin_item is null)
    or (p_pin is not null and (not delivered or p_pin!~'^[0-9]{8}$')) then raise exception 'gc_invalid';end if;
  payload:=sha256(convert_to(jsonb_build_array(p_actor,p_request,p_shipment,p_action,p_version,p_carrier,p_tracking,p_note,p_pin_item)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended('gc.iraq.'||p_key,0));
  select fingerprint into prior from (
    select fingerprint from public.gc_iraq_shipments where id=p_key
    union all select fingerprint from public.gc_iraq_results where id=p_key
  ) k;
  if found then
    if prior<>payload then raise exception 'gc_conflict';end if;
    return jsonb_build_object('saved',p_key,'replayed',true);
  end if;
  select customer_id into customer from public.gc_erbil_requests
    where id=p_request and mode='forward' and customer_pays;
  if not found then raise exception 'gc_conflict';end if;
  -- Booking, returns, delivery and edits made simultaneously use the same line locks.
  perform 1 from public.cargo_load_items i join public.gc_erbil_request_items ri on ri.item_id=i.id
    where ri.request_id=p_request order by i.id for update of i;
  select * into consignment from public.gc_iraq_shipments where request_id=p_request;
  if consignment.id is distinct from p_shipment then raise exception 'gc_conflict';end if;
  manifest:=public.gc_iraq_manifest_v1(p_request,p_shipment);
  if (manifest->>'version') is distinct from p_version or (manifest->>'ready') is distinct from 'true'
    then raise exception 'gc_choice_changed';end if;
  select array_agg((line->>'item')::uuid order by line->>'item') into ids from jsonb_array_elements(manifest->'lines') line;
  if not sent and (select count(*) from public.gc_iraq_members where shipment_id=p_shipment and result_id is null)<>cardinality(ids)
    then raise exception 'gc_conflict';end if;
  if delivered and ((p_pin_item is null and exists(select 1 from jsonb_array_elements(manifest->'lines') j where j->>'protected'='true'))
    or (p_pin_item is not null and not exists(select 1 from jsonb_array_elements(manifest->'lines') j
       where j->>'item'=p_pin_item::text and j->>'protected'='true'))) then raise exception 'gc_receipt_required';end if;
  if sent then
    if exists(select 1 from public.gc_iraq_shipments where lower(btrim(carrier))=lower(btrim(p_carrier)) and tracking=p_tracking)
      then raise exception 'gc_conflict';end if;
    if exists(select 1 from public.cargo_parcels p join public.cargo_parcels other on other.packed_carton_id=p.packed_carton_id
       where p.item_id=any(ids) and not other.item_id=any(ids) and other.delivered_at is null) then raise exception 'gc_blocked';end if;
    for parcel in select unit from (
      select p.id unit from public.cargo_parcels p where p.item_id=any(ids)
      union select p.packed_carton_id from public.cargo_parcels p where p.item_id=any(ids) and p.packed_carton_id is not null
    ) u order by unit loop
      perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||parcel::text,0));
      if (select kind from public.gc_stock_events where depot='hawler' and parcel_id=parcel and kind<>'move'
        order by created_at desc,id limit 1) in ('damage','hold') then raise exception 'gc_blocked';end if;
    end loop;
  end if;
  if not p_commit then return jsonb_build_object('ready',true);end if;
  select path into evidence from public.gc_evidence_intents
    where id=p_key and subject=p_request and actor=p_actor and purpose=case when p_action='returned' then 'returned' else 'delivery' end;
  if not found then raise exception 'gc_invalid';end if;
  if sent then
    insert into public.gc_iraq_shipments(id,request_id,actor,carrier,tracking,fingerprint)
      values(p_key,p_request,p_actor,btrim(p_carrier),p_tracking,payload);
    insert into public.gc_iraq_members(shipment_id,item_id) select p_key,u from unnest(ids) u;
  else
    selected:=case when p_pin_item is not null then array[p_pin_item] else ids end;
    if delivered then
      select jsonb_object_agg(x::text,p_request) into requests from unnest(selected) x;
      prev:=current_setting('gc.iraq_receipt',true);
      perform set_config('gc.iraq_receipt',p_shipment::text,true);
      result:=public.gc_erbil_handover_v1(selected,p_actor,consignment.carrier,btrim(p_note),
        jsonb_build_array(jsonb_build_object('path',evidence,'at',now_at)),p_pin,requests);
      perform set_config('gc.iraq_receipt',coalesce(prev,''),true);
      if result->>'mismatch'='true' then return jsonb_build_object('mismatch',true);end if;
      if jsonb_array_length(result->'items') is distinct from cardinality(selected) then raise exception 'gc_conflict';end if;
    end if;
    insert into public.gc_iraq_results(id,shipment_id,actor,state,note,fingerprint)
      values(p_key,p_shipment,p_actor,p_action,btrim(p_note),payload);
    update public.gc_iraq_members set result_id=p_key where shipment_id=p_shipment and item_id=any(selected) and result_id is null;
    if (select count(*) from public.gc_iraq_members where result_id=p_key)<>cardinality(selected) then raise exception 'gc_conflict';end if;
  end if;
  return jsonb_build_object('saved',p_key,'replayed',false,'remaining',
    (select count(*) from public.gc_iraq_members where shipment_id=coalesce(p_shipment,p_key) and result_id is null));
end $$;

revoke all on function public.gc_iraq_manifest_v1(uuid,uuid),
  public.gc_iraq_event_v1(uuid,uuid,uuid,uuid,text,text,text,text,text,uuid,text,boolean)
  from public,anon,authenticated;
grant execute on function public.gc_iraq_manifest_v1(uuid,uuid),
  public.gc_iraq_event_v1(uuid,uuid,uuid,uuid,text,text,text,text,text,uuid,text,boolean)
  to service_role;

-- Operational history is available after delivery. Do not include contact details,
-- signature, image paths or the identity of the customer collecting the goods.
create function public.gc_iraq_log_v1(p_actor uuid,p_find text,p_skip int)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare q text:=lower(nullif(trim(p_find),'')); response jsonb;
begin
  if public.gc_erbil_staff_v1(p_actor) is not true then raise exception 'gc_forbidden'; end if;
  if length(q)>100 or p_skip is null or p_skip not between 0 and 1000000 then raise exception 'gc_invalid';end if;
  with matches as (
    select s.id,s.request_id,s.sent_at,s.carrier,s.tracking,r.city
    from public.gc_iraq_shipments s join public.gc_erbil_requests r on r.id=s.request_id
    where q is null or strpos(lower(s.carrier),q)>0 or strpos(lower(s.tracking),q)>0 or strpos(lower(r.city),q)>0
      or exists(select 1 from public.gc_iraq_members m join public.cargo_load_items i on i.id=m.item_id
        join public.cargo_loads l on l.id=i.load_id where m.shipment_id=s.id and
         (strpos(lower(l.load_code),q)>0 or strpos(translate(lower(i.gc_code),' -',''),translate(q,' -',''))>0))
  ), page as (
    select * from matches order by sent_at desc,id limit 20 offset p_skip
  ), records as (
    select s.*,count(*) as lines,count(*) filter(where o.state='delivered') as delivered,
      count(*) filter(where o.state='returned') as returned,count(*) filter(where m.result_id is null) as remaining,
      (array_agg(m.item_id order by m.item_id) filter(where m.result_id is null))[1] as pending_item,
      max(i.gc_code) as gc_code,string_agg(distinct l.load_code,', ' order by l.load_code) as loads,
      (select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'state',e.state,'at',e.finished_at,
        'reason',case when e.state='returned' then e.note end) order by e.finished_at),'[]')
        from public.gc_iraq_results e where e.shipment_id=s.id) as proof
    from page s join public.gc_iraq_members m on m.shipment_id=s.id
      join public.cargo_load_items i on i.id=m.item_id join public.cargo_loads l on l.id=i.load_id
      left join public.gc_iraq_results o on o.id=m.result_id
    group by s.id,s.request_id,s.sent_at,s.carrier,s.tracking,s.city
  )
  select jsonb_build_object('total',(select count(*) from matches),'skip',p_skip,'rows',
    coalesce(jsonb_agg(to_jsonb(d) order by d.sent_at desc,d.id),'[]')) into response from records d;
  return response;
end $$;
create function public.gc_iraq_proof_v1(p_actor uuid,p_key uuid,p_request uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare image_type text;
begin
  if public.gc_erbil_staff_v1(p_actor) is not true then raise exception 'gc_forbidden';end if;
  select e.purpose into image_type from public.gc_evidence_intents e
    join public.gc_iraq_shipments s on s.request_id=e.subject
    where e.id=p_key and e.subject=p_request and
      (e.id=s.id or exists(select 1 from public.gc_iraq_results r where r.id=e.id and r.shipment_id=s.id));
  if not found then raise exception 'gc_forbidden';end if;
  return jsonb_build_object('purpose',image_type);
end $$;
revoke all on function public.gc_iraq_log_v1(uuid,text,int),public.gc_iraq_proof_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.gc_iraq_log_v1(uuid,text,int),public.gc_iraq_proof_v1(uuid,uuid,uuid) to service_role;
