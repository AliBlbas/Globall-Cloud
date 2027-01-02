-- Goods that the origin could not register carry the labels of their courier. Erbil scans them once: the save that
-- makes the line also registers and receives each parcel under its own tracking number.

-- What is already known about tracking numbers: goods that are registered (also a number read from a photo of the
-- origin), and the customers who announced a parcel in advance.
create function public.cargo_erbil_labels_v1(p_actor uuid,p_codes text[]) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin'))
    then raise exception 'gc_forbidden'; end if;
  if (cardinality(p_codes) between 1 and 300) is not true then raise exception 'cargo_register_invalid'; end if;
  return jsonb_build_object(
    'taken',(select coalesce(jsonb_agg(jsonb_build_object('code',k.code,'load_id',l.id,'load_code',l.load_code,'gc_code',i.gc_code,
        'customer_label',i.customer_label,'item_type',i.item_type,'received',k.received) order by k.code),'[]')
      from (select tracking_number as code,item_id,erbil_scanned_at is not null as received
          from public.cargo_parcels where tracking_number=any(p_codes)
        union all
        select distinct on (reference) reference,item_id,false
          from gc_receiving.photo_waybills where reference=any(p_codes)) k
      join public.cargo_load_items i on i.id=k.item_id join public.cargo_loads l on l.id=i.load_id),
    'owners',(select coalesce(jsonb_agg(jsonb_build_object('code',a.tracking_number,'gc_code',d.gc_code) order by a.tracking_number),'[]')
      from public.cargo_prealerts a join public.customer_directory d on d.id=a.directory_customer_id
      where a.status='waiting' and d.is_active and d.gc_code is not null and a.tracking_number=any(p_codes)));
end $$;

-- As cargo_erbil_register_line_v1, plus the scanned labels (p_labels: [{code, carrier, method}]). A labelled parcel is one
-- of the pieces and keeps its number; a sticker goes only on a carton without a label, so nothing is counted twice.
create function public.cargo_erbil_register_line_v2(p_load uuid,p_actor uuid,p_line jsonb,p_codes text[],p_add_to uuid,p_labels jsonb,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  trip public.cargo_loads; line public.cargo_load_items; draft public.cargo_load_items;
  qty numeric; measured boolean; away boolean; arrived timestamptz; received date; taken jsonb;
  labels constant text[]:=array(select x->>'code' from jsonb_array_elements(p_labels) x);
  scanned constant integer:=cardinality(labels);
begin
  if not exists(select 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin'))
    then raise exception 'gc_forbidden'; end if;
  -- The same parent lock as receiving, scanning, weighing and departure.
  select * into trip from public.cargo_loads where id=p_load for update;
  if not found then raise exception 'cargo_load_not_found' using errcode='P0002'; end if;
  draft:=jsonb_populate_record(null::public.cargo_load_items,p_line);
  if scanned=0 then
    -- The codes belong to one save, so a second attempt after a lost answer finds the first.
    select i.* into line from public.cargo_parcels p join public.cargo_load_items i on i.id=p.item_id
      where p.tracking_number=p_codes[1] and p.load_id=p_load and p.created_by=p_actor;
    if found then return jsonb_build_object('item',to_jsonb(line),'repeated',true); end if;
  else
    -- A label belongs to one parcel for ever. Known under the same request, it is the save whose answer was lost.
    taken:=public.cargo_erbil_labels_v1(p_actor,labels)->'taken';
    if jsonb_array_length(taken)>0 then
      select i.* into line from public.cargo_load_items i where i.load_id=p_load and scanned=
        (select count(*) from public.cargo_parcels p where p.item_id=i.id and p.created_by=p_actor and p.receive_session=p_request and p.tracking_number=any(labels));
      if found then return jsonb_build_object('item',to_jsonb(line),'repeated',true); end if;
      return jsonb_build_object('taken',taken);
    end if;
  end if;
  if trip.status='closed' then raise exception 'cargo_load_closed'; end if;
  if trip.status<>'arrived' then raise exception 'cargo_load_not_arrived'; end if;

  if (draft.boxes+draft.pieces>0 and scanned<=draft.pieces and (scanned=0 or p_request is not null)
      and cardinality(p_codes)=greatest(draft.boxes,case when scanned=0 then 1 else 0 end) and cardinality(p_codes)<=999
      and coalesce(draft.weight_kg,1)>0 and coalesce(draft.cbm,1)>0) is not true then raise exception 'cargo_register_invalid'; end if;
  draft.dubai_received_dates:=coalesce((select array_agg(distinct d order by d) from unnest(draft.dubai_received_dates) d),'{}');
  qty:=case when trip.billing_unit='cbm' then draft.cbm else draft.weight_kg end;
  arrived:=coalesce(trip.arrived_at,now());
  received:=coalesce(draft.dubai_received_dates[cardinality(draft.dubai_received_dates)],(arrived at time zone 'Asia/Baghdad')::date);

  select * into line from public.cargo_load_items
    where load_id=p_load and customer_key=coalesce(draft.directory_customer_id::text,upper(btrim(draft.customer_label))) and item_type=draft.item_type for update;
  if found then
    measured:=line.erbil_arrived_at is not null and case when line.billing_unit='cbm' then line.cbm else line.weight_kg end is not null;
    away:=exists(select 1 from public.gc_iraq_members where item_id=line.id and result_id is null)
      or exists(select 1 from public.gc_trip_stops where item_id=line.id and status in ('assigned','out','delayed'));
    if p_add_to is null then
      return jsonb_build_object('exists',to_jsonb(line),'measured',measured,
        'locked',case when line.delivered_at is not null then 'delivered' when away then 'out' end);
    end if;
  end if;
  -- private.gc_recheck_loading() reads this: goods registered here were never in the count of the origin.
  perform set_config('gc.erbil_register',p_load::text,true);
  if p_add_to is null then
    insert into public.cargo_load_items(load_id,directory_customer_id,gc_code,customer_label,item_type,billing_unit,boxes,pieces,
        weight_kg,cbm,rate_usd_per_kg,dubai_received_dates,erbil_photos,erbil_arrived_at,registered_in_erbil,created_by,updated_by)
      values(p_load,draft.directory_customer_id,draft.gc_code,btrim(draft.customer_label),draft.item_type,trip.billing_unit,draft.boxes,draft.pieces,
        draft.weight_kg,draft.cbm,draft.rate_usd_per_kg,draft.dubai_received_dates,coalesce(draft.erbil_photos,'[]'),
        case when qty is not null then arrived end,true,p_actor,p_actor)
      returning * into line;
  else
    if line.id is distinct from p_add_to then raise exception 'cargo_register_changed'; end if;
    if line.delivered_at is not null then raise exception 'cargo_already_delivered'; end if;
    if away then raise exception 'cargo_goods_out'; end if;
    -- A line is weighed as a whole: an addition has a weight exactly when the rest has one.
    if measured is distinct from (qty is not null) then raise exception 'cargo_register_weight'; end if;
    update public.cargo_load_items set boxes=boxes+draft.boxes,pieces=pieces+draft.pieces,
        weight_kg=coalesce(weight_kg+draft.weight_kg,weight_kg),cbm=coalesce(cbm+draft.cbm,cbm),
        rate_usd_per_kg=coalesce(rate_usd_per_kg,draft.rate_usd_per_kg),
        dubai_received_dates=array(select distinct d from unnest(dubai_received_dates||draft.dubai_received_dates) d order by d),
        erbil_photos=erbil_photos||coalesce(draft.erbil_photos,'[]'),updated_by=p_actor
      where id=line.id returning * into line;
  end if;
  insert into public.cargo_parcels(tracking_number,carrier,kind,carton_no,carton_total,load_id,item_id,directory_customer_id,gc_code,
      received_on,read_method,receive_session,created_by,erbil_scanned_at,erbil_scanned_by)
    select c.code,c.carrier,c.kind,c.n,c.total,p_load,line.id,line.directory_customer_id,line.gc_code,received,c.method,c.save,p_actor,arrived,p_actor
    from (select code,'GLOBALL CLOUD' as carrier,'sticker' as kind,n::integer as n,cardinality(p_codes) as total,'manual' as method,null::uuid as save
        from unnest(p_codes) with ordinality as s(code,n)
      union all
      select x->>'code',nullif(btrim(x->>'carrier'),''),'carrier',null,null,coalesce(x->>'method','manual'),p_request from jsonb_array_elements(p_labels) x) c;
  perform set_config('gc.erbil_register','',true);
  return jsonb_build_object('item',to_jsonb(line));
end $$;
-- One set of rules for both: the page before this one goes on saving goods without labels.
create or replace function public.cargo_erbil_register_line_v1(p_load uuid,p_actor uuid,p_line jsonb,p_codes text[],p_add_to uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select public.cargo_erbil_register_line_v2(p_load,p_actor,p_line,p_codes,p_add_to,'[]',null) $$;
revoke all on function public.cargo_erbil_labels_v1(uuid,text[]),public.cargo_erbil_register_line_v2(uuid,uuid,jsonb,text[],uuid,jsonb,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.cargo_erbil_labels_v1(uuid,text[]),public.cargo_erbil_register_line_v2(uuid,uuid,jsonb,text[],uuid,jsonb,uuid)
  to service_role;
