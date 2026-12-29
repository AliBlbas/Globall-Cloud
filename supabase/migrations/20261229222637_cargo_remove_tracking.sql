-- Correct one saved waybill without deleting the line, its photos or its other parcels.
-- The parcel UUID matters: the same number may already have been scanned again.
create function public.cargo_remove_tracking_v1(
  p_actor uuid, p_load_id uuid, p_item_id uuid, p_parcel_id uuid, p_tracking text,
  p_expected_updated_at timestamptz, p_adjust text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  shipment public.cargo_loads;
  line public.cargo_load_items;
  parcel public.cargo_parcels;
  actor_name text;
  units integer;
begin
  select full_name into actor_name from public.staff where id = p_actor and is_active for share;
  if not found then raise exception 'gc_forbidden'; end if;
  -- Same lock order as receiving, sealing and loading.
  select * into shipment from public.cargo_loads where id = p_load_id for update;
  if not found or (shipment.origin = any(public.gc_depots(p_actor))) is not true
    then raise exception 'gc_forbidden'; end if;
  if shipment.status is distinct from 'receiving' or shipment.registered_in_erbil
     or shipment.shipped_at is not null or shipment.arrived_at is not null or shipment.closed_at is not null
    then raise exception 'cargo_tracking_locked'; end if;
  select * into line from public.cargo_load_items where id = p_item_id and load_id = p_load_id for update;
  if not found or p_expected_updated_at is null or line.updated_at is distinct from p_expected_updated_at
    then raise exception 'cargo_tracking_changed'; end if;
  if line.registered_in_erbil or line.erbil_arrived_at is not null or line.delivered_at is not null
    then raise exception 'cargo_tracking_locked'; end if;
  select * into parcel from public.cargo_parcels
    where id = p_parcel_id and tracking_number = p_tracking and item_id = p_item_id and load_id = p_load_id
    for update;
  if not found then raise exception 'cargo_tracking_changed'; end if;
  -- A stock writer takes this lock before it checks the inventory. Do not wait
  -- for it while holding the load lock that the stock writer may also need.
  if parcel.kind is distinct from 'carrier' or parcel.packed_carton_id is not null
     or parcel.erbil_scanned_at is not null or parcel.delivered_at is not null
     or not pg_try_advisory_xact_lock(hashtextextended('gc:stock:' || parcel.id::text, 0))
    then raise exception 'cargo_tracking_locked'; end if;
  if exists (select 1 from public.gc_loading_checks where unit_id = parcel.id and voided_at is null)
     or exists (select 1 from public.gc_stock_events where parcel_id = parcel.id)
     or exists (select 1 from public.gc_expected_units u where u.parcel_id = parcel.id
        and not exists (select 1 from public.gc_stocktake_results r where r.stocktake_id = u.stocktake_id))
    then raise exception 'cargo_tracking_locked'; end if;

  -- A waybill does not store a quantity. Keep the goods by default. An explicit
  -- extra scan may subtract one only on a homogeneous, one-code-per-unit line.
  if p_adjust is null or p_adjust not in ('none','boxes','pieces') then raise exception 'cargo_tracking_changed'; end if;
  if p_adjust <> 'none' then
    select count(*) into units from public.cargo_parcels where item_id = line.id;
    if units < 2
       or line.boxes is distinct from (case p_adjust when 'boxes' then units else 0 end)
       or line.pieces is distinct from (case p_adjust when 'pieces' then units else 0 end)
       or exists (select 1 from public.cargo_parcels where item_id = line.id
                  and (kind <> 'carrier' or packed_carton_id is not null))
      then raise exception 'cargo_tracking_changed'; end if;
  end if;
  -- The existing pre-alert trigger reopens only the matching received alert.
  delete from public.cargo_parcels where id = parcel.id;
  if not found then raise exception 'cargo_tracking_changed'; end if;
  update public.cargo_load_items
    set boxes = boxes - (p_adjust = 'boxes')::int, pieces = pieces - (p_adjust = 'pieces')::int,
        updated_by = p_actor
    where id = line.id returning * into strict line;
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values (p_actor,actor_name,'cargo.tracking_removed',line.id::text,
      jsonb_build_object('load_id',shipment.id,'parcel_id',parcel.id,'tracking',parcel.tracking_number,
        'session',parcel.receive_session,'adjust',p_adjust,'boxes',line.boxes,'pieces',line.pieces)::text);
  return jsonb_build_object('removed_id',parcel.id,'tracking_number',parcel.tracking_number,
    'item_id',line.id,'load_id',shipment.id,'boxes',line.boxes,'pieces',line.pieces);
end $$;
revoke all on function public.cargo_remove_tracking_v1(uuid,uuid,uuid,uuid,text,timestamptz,text)
  from public, anon, authenticated;
grant execute on function public.cargo_remove_tracking_v1(uuid,uuid,uuid,uuid,text,timestamptz,text)
  to service_role;
