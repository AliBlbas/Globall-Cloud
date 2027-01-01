-- A distinct waybill counts once. A box replaces one piece, never its
-- tracking number or picture. Existing receipts are not recalculated.
begin;
set local lock_timeout = '3s';

create or replace function public.cargo_receive_photo_links_v1(
  p_batch uuid, p_actor uuid, p_load_id uuid, p_binding jsonb, p_total integer,
  p_args jsonb, p_photos jsonb, p_tracks jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  photos jsonb;
  result jsonb;
  line_id uuid;
  codes text[];
  staff_name text;
  owner_id uuid := (p_args->>'p_customer_id')::uuid;
  boxes integer := (p_args->>'p_boxes')::integer;
  pieces integer := (p_args->>'p_pieces')::integer;
  named boolean := coalesce((p_binding->>'named_customer')::boolean,false);
begin
  if p_total is null or p_total not between 2 and 1000
     or jsonb_typeof(p_tracks) is distinct from 'array' or jsonb_array_length(p_tracks)<>p_total
     or (p_tracks->>0) is distinct from (p_args->>'p_tracking')
     or coalesce(p_binding->>'photo_key','') !~ '^[0-9a-f]{64}$'
     or exists (select 1 from jsonb_array_elements(p_tracks) t where jsonb_typeof(t)<>'string'
        or (t#>>'{}') ~ '^GCN?-' or (t#>>'{}') !~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$')
    then raise exception 'cargo_photo_invalid'; end if;
  select array_agg(distinct n) into codes from jsonb_array_elements_text(p_tracks) n;
  -- Only an explicit, named intake can omit the directory customer. Do
  -- not let a missing GC or a pre-alert silently change the recipient.
  if (owner_id is null) <> named or (named and (
        p_args->>'p_gc_code' is not null or p_args->>'p_prealert_id' is not null
        or coalesce(length(btrim(p_args->>'p_label')),0) not between 1 and 120
        or btrim(p_args->>'p_label') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     )) then raise exception 'cargo_photo_other'; end if;
  if (p_binding->>'photo_pieces')::boolean is not true
      or (p_binding->>'stickers')::boolean is not false or (p_args->>'p_confirmed')::boolean is true
      or boxes is null or pieces is null or boxes not between 0 and 1000 or pieces not between 0 and 1000
      or (boxes > 0 and (p_binding->>'photo_split')::boolean is not true)
      or boxes + pieces <> cardinality(codes)
    then raise exception 'cargo_photo_quantity'; end if;

  -- For a direct upload (<=8), stage and finalize in the same transaction.
  -- Large uploads arrive in the existing resumable, actor-bound batch.
  if p_photos is not null then
    if jsonb_array_length(p_photos)<>p_total then raise exception 'cargo_photo_invalid'; end if;
    perform public.cargo_photo_stage_v1(p_batch,p_actor,p_load_id,p_binding,p_total,0,p_photos);
  end if;
  select b.photos into photos from gc_receiving.photo_batches b where b.batch=p_batch for update;
  result := public.cargo_photo_receive_v1(p_batch,p_actor,p_load_id,p_binding,p_total,p_args);
  if (result->>'replayed')::boolean then return result; end if;
  line_id := (result#>>'{item,id}')::uuid;
  if line_id is null or jsonb_array_length(photos)<>p_total then raise exception 'cargo_photo_invalid'; end if;

  if named and (result#>>'{item,directory_customer_id}' is not null
      or result#>>'{item,gc_code}' is not null
      or upper(btrim(result#>>'{item,customer_label}')) is distinct from upper(btrim(p_args->>'p_label')))
    then raise exception 'cargo_photo_other'; end if;
  if cardinality(codes)>1 then
    -- The existing review handles the first parcel. An additional label
    -- cannot inherit that customer's override or a different pre-alert.
    perform 1 from public.cargo_prealerts a where a.tracking_number=any(codes)
      and a.status='waiting' order by a.tracking_number for update;
    if exists (select 1 from public.cargo_prealerts a where a.tracking_number=any(codes)
      and a.status='waiting' and a.directory_customer_id is distinct from owner_id)
      or exists (select 1 from gc_receiving.photo_waybills w join public.cargo_load_items i on i.id=w.item_id
        where w.reference=any(codes) and i.directory_customer_id is distinct from owner_id)
      then raise exception 'cargo_photo_other'; end if;
    begin
      insert into public.cargo_parcels (tracking_number,load_id,item_id,directory_customer_id,
        gc_code,received_on,photo_path,read_method,created_by)
      select n.code, p_load_id, line_id, owner_id, p_args->>'p_gc_code',
        (p_args->>'p_received_on')::date, photos->(min(n.pos)::integer-1)->>'path','manual',p_actor
      from jsonb_array_elements_text(p_tracks) with ordinality as n(code,pos)
      where n.code<>p_args->>'p_tracking' group by n.code order by n.code;
    exception when unique_violation then raise exception 'cargo_parcel_duplicate';
    end;
    select s.full_name into staff_name from public.staff s where s.id=p_actor and s.is_active;
    insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
      values (p_actor,staff_name,'cargo.photo_receive',line_id::text,
        jsonb_build_object('tracking',codes,'photos',p_total,'load_id',p_load_id)::text);
  end if;

  insert into gc_receiving.photo_waybills(item_id,path,parcel_id)
    select line_id, photos->(n.pos::integer-1)->>'path', p.id
    from jsonb_array_elements_text(p_tracks) with ordinality as n(code,pos)
    join public.cargo_parcels p on p.item_id=line_id and p.tracking_number=n.code and p.kind='carrier';
  if (select count(*) from gc_receiving.photo_waybills w
      join jsonb_array_elements(photos) f on f->>'path'=w.path where w.item_id=line_id)<>p_total
    then raise exception 'cargo_photo_mismatch'; end if;
  return result;
end;
$$;

-- Reclassify the whole intake line, separately from physical packing.
-- Use the same lock order as receipt/dispatch and never touch evidence.
create function public.cargo_split_units_v1(
  p_actor uuid, p_load_id uuid, p_item_id uuid, p_expected timestamptz,
  p_boxes integer, p_pieces integer
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  item public.cargo_load_items;
  saved public.cargo_load_items;
  staff_name text;
begin
  if p_boxes is null or p_pieces is null or p_boxes not between 0 and 9999
     or p_pieces not between 0 and 99999 or p_boxes + p_pieces < 1
    then raise exception 'cargo_photo_quantity'; end if;
  perform 1 from public.cargo_loads l where l.id=p_load_id
      and coalesce(l.origin,'dubai')='dubai' and l.status='receiving'
      and not coalesce(l.registered_in_erbil,false) for update;
  if not found then raise exception 'cargo_load_not_receiving'; end if;
  perform gc_receiving.check_origin(p_actor,p_load_id,'dubai');
  select * into item from public.cargo_load_items where id=p_item_id and load_id=p_load_id for update;
  if not found or p_expected is null or item.updated_at is distinct from p_expected
     or item.registered_in_erbil or item.erbil_arrived_at is not null or item.delivered_at is not null
     or exists (select 1 from public.cargo_parcels p where p.item_id=p_item_id
          and (p.kind <> 'carrier' or p.packed_carton_id is not null or p.erbil_scanned_at is not null or p.delivered_at is not null))
     or not exists (select 1 from public.cargo_parcels p where p.item_id=p_item_id and p.kind='carrier')
    then raise exception 'cargo_split_changed'; end if;
  if p_boxes + p_pieces is distinct from item.boxes + item.pieces
    then raise exception 'cargo_photo_quantity'; end if;
  if (item.boxes,item.pieces)=(p_boxes,p_pieces) then return to_jsonb(item); end if;
  update public.cargo_load_items set boxes=p_boxes,pieces=p_pieces,updated_by=p_actor
    where id=p_item_id returning * into strict saved;
  select s.full_name into staff_name from public.staff s where s.id=p_actor;
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values (p_actor,staff_name,'cargo.split_units',p_item_id::text,
      jsonb_build_object('load_id',p_load_id,'before_boxes',item.boxes,'before_pieces',item.pieces,
                         'boxes',p_boxes,'pieces',p_pieces)::text);
  return to_jsonb(saved);
end;
$$;

revoke all on function public.cargo_receive_photo_links_v1(uuid,uuid,uuid,jsonb,integer,jsonb,jsonb,jsonb),
  public.cargo_split_units_v1(uuid,uuid,uuid,timestamptz,integer,integer) from public,anon,authenticated;
grant execute on function public.cargo_receive_photo_links_v1(uuid,uuid,uuid,jsonb,integer,jsonb,jsonb,jsonb),
  public.cargo_split_units_v1(uuid,uuid,uuid,timestamptz,integer,integer) to service_role;
commit;
