-- Replace one mistaken courier barcode on the original receiving record.
-- Keep the unit, session, evidence, quantities, weights, charges and ownership.
set local lock_timeout = '2s';

create function public.cargo_replace_tracking_v1(
  p_actor uuid, p_load_id uuid, p_item_id uuid, p_parcel_id uuid,
  p_tracking text, p_expected_updated_at timestamptz, p_replacement text
) returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='2s' as $$
declare
  actor_name text;
  shipment public.cargo_loads;
  line public.cargo_load_items;
  parcel public.cargo_parcels;
  previous public.cargo_prealerts;
  incoming public.cargo_prealerts;
begin
  select full_name into actor_name from public.staff
    where id=p_actor and is_active and active is not false for share;
  if not found then raise exception 'gc_forbidden'; end if;
  if p_replacement is null or p_replacement !~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$'
     or p_replacement ~ '^(GCN?[-_]|GC[0-9]+$|GCBIN|M[0-9]{12,16}$|C[0-9]{13,17}$)' or p_replacement=p_tracking
    then raise exception 'cargo_tracking_invalid'; end if;

  select * into shipment from public.cargo_loads where id=p_load_id for update;
  if not found or shipment.origin is null or shipment.origin not in ('dubai','china','usa')
     or (shipment.origin=any(public.gc_depots(p_actor))) is not true
    then raise exception 'gc_forbidden'; end if;
  if shipment.status is distinct from 'receiving' or shipment.registered_in_erbil
     or shipment.shipped_at is not null or shipment.arrived_at is not null or shipment.closed_at is not null
    then raise exception 'cargo_tracking_locked'; end if;
  select * into line from public.cargo_load_items where id=p_item_id and load_id=p_load_id for update;
  if not found or p_expected_updated_at is null or line.updated_at is distinct from p_expected_updated_at
    then raise exception 'cargo_tracking_changed'; end if;
  if line.registered_in_erbil or line.erbil_arrived_at is not null or line.delivered_at is not null
    then raise exception 'cargo_tracking_locked'; end if;
  select * into parcel from public.cargo_parcels
    where id=p_parcel_id and tracking_number=p_tracking and item_id=p_item_id and load_id=p_load_id for update;
  if not found or (parcel.directory_customer_id,parcel.gc_code) is distinct from (line.directory_customer_id,line.gc_code)
    then raise exception 'cargo_tracking_changed'; end if;
  if parcel.kind is distinct from 'carrier' or parcel.packed_carton_id is not null
     or parcel.erbil_scanned_at is not null or parcel.delivered_at is not null
     or not pg_try_advisory_xact_lock(hashtextextended('gc:stock:'||parcel.id::text,0))
    then raise exception 'cargo_tracking_locked'; end if;
  if exists(select 1 from public.gc_loading_checks where unit_id=parcel.id and voided_at is null)
     or exists(select 1 from public.gc_stock_events where parcel_id=parcel.id)
     or exists(select 1 from public.gc_expected_units u where u.parcel_id=parcel.id
       and not exists(select 1 from public.gc_stocktake_results r where r.stocktake_id=u.stocktake_id))
     or exists(select 1 from public.gc_counted_units u join public.gc_stocktakes s on s.id=u.stocktake_id
       where s.depot=shipment.origin and s.kind='carrier' and u.tracking in (p_tracking,p_replacement)
       and not exists(select 1 from public.gc_stocktake_results r where r.stocktake_id=u.stocktake_id))
    then raise exception 'cargo_tracking_locked'; end if;

  -- Use the same locks as pre-alert registration. An UPDATE does not fire
  -- the normal arrival/deletion trigger, so reconcile only exact matches.
  if (parcel.directory_customer_id is not null and not pg_try_advisory_xact_lock(
        hashtextextended('cargo_prealert_customer:'||parcel.directory_customer_id::text,0)))
     or not pg_try_advisory_xact_lock(hashtextextended('cargo_prealert_tracking:'||p_tracking,0))
     or not pg_try_advisory_xact_lock(hashtextextended('cargo_prealert_tracking:'||p_replacement,0))
    then raise exception 'cargo_tracking_changed'; end if;
  if exists(select 1 from public.cargo_parcels where tracking_number=p_replacement)
    then raise exception 'cargo_tracking_taken'; end if;
  select * into previous from public.cargo_prealerts
    where tracking_number=p_tracking and status<>'cancelled' for update;
  if found and (previous.status is distinct from 'received' or parcel.directory_customer_id is null
      or previous.directory_customer_id is distinct from parcel.directory_customer_id
      or (previous.parcel_id,previous.item_id,previous.load_id) is distinct from (parcel.id,line.id,shipment.id))
    then raise exception 'cargo_tracking_changed'; end if;
  if exists(select 1 from public.cargo_prealerts where parcel_id=parcel.id and id is distinct from previous.id)
    then raise exception 'cargo_tracking_changed'; end if;
  select * into incoming from public.cargo_prealerts
    where tracking_number=p_replacement and status<>'cancelled' for update;
  if found and (incoming.status is distinct from 'waiting' or parcel.directory_customer_id is null
      or incoming.directory_customer_id is distinct from parcel.directory_customer_id
      or incoming.origin is distinct from shipment.origin or incoming.parcel_id is not null or incoming.load_id is not null
      or incoming.item_id is not null or incoming.received_at is not null)
    then raise exception 'cargo_tracking_taken'; end if;
  if previous.id is not null and incoming.id is null and
      (select count(*) from public.cargo_prealerts where directory_customer_id=parcel.directory_customer_id and status='waiting')>=300
    then raise exception 'cargo_tracking_locked'; end if;

  update public.cargo_parcels set tracking_number=p_replacement where id=parcel.id;
  if not found then raise exception 'cargo_tracking_changed'; end if;
  if previous.id is not null then
    update public.cargo_prealerts set status='waiting',received_at=null,parcel_id=null,load_id=null,item_id=null
      where id=previous.id;
    if not found then raise exception 'cargo_tracking_changed'; end if;
  end if;
  if incoming.id is not null then
    update public.cargo_prealerts set status='received',received_at=parcel.created_at,
      parcel_id=parcel.id,load_id=shipment.id,item_id=line.id where id=incoming.id;
    if not found then raise exception 'cargo_tracking_changed'; end if;
  end if;
  -- Advance the existing optimistic revision, without updating billable fields.
  update public.cargo_load_items set updated_by=p_actor where id=line.id returning * into strict line;
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(p_actor,actor_name,'cargo.tracking_replaced',line.id::text,
      jsonb_build_object('load_id',shipment.id,'parcel_id',parcel.id,'previous',p_tracking,'tracking',p_replacement,
        'session',parcel.receive_session,'boxes',line.boxes,'pieces',line.pieces)::text);
  return jsonb_build_object('replaced_id',parcel.id,'previous',p_tracking,'tracking_number',p_replacement,
    'item_id',line.id,'load_id',shipment.id,'boxes',line.boxes,'pieces',line.pieces);
exception
  when lock_not_available or deadlock_detected then raise exception 'cargo_tracking_changed';
  when unique_violation then raise exception 'cargo_tracking_taken';
end $$;
revoke all on function public.cargo_replace_tracking_v1(uuid,uuid,uuid,uuid,text,timestamptz,text)
  from public,anon,authenticated;
grant execute on function public.cargo_replace_tracking_v1(uuid,uuid,uuid,uuid,text,timestamptz,text)
  to service_role;
