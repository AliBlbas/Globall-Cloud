-- One read-only snapshot per lookup. Count origin labels, including a sealed
-- carton's individual contents, separately from physical cartons in the manifest.
begin;
set local lock_timeout='3s';
create function public.gc_erbil_tracking_v1(p_actor uuid,p_tracking text,p_find text,p_skip integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  parcel public.cargo_parcels;
  outer_box public.cargo_packed_cartons;
  target public.cargo_load_items;
  trip public.cargo_loads;
  report jsonb;
  term text:=upper(btrim(coalesce(p_find,'')));
  arrived timestamptz;
  label_kind text;
begin
  if not ('hawler'=any(public.gc_depots(p_actor))) or not exists (
    select 1 from public.staff where id=p_actor and is_active and active is not false
    and (role<>'warehouse_erbil' or lower(btrim(branch)) in ('all','hawler','erbil'))
  ) then raise exception 'gc_forbidden'; end if;
  if p_tracking is null or p_tracking !~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$'
    or p_skip is null or p_skip not between 0 and 10000000 or p_skip%25<>0
    or term !~ '^[A-Z0-9._/-]{0,60}$' then raise exception 'gc_manifest_invalid'; end if;

  -- Only a physical booking can have a receipt status. A historical photo
  -- stays available through cargo_waybill_owner_v1, never as a booked parcel.
  select * into parcel from public.cargo_parcels where tracking_number=p_tracking;
  if found then
    if parcel.kind='carrier' and
      (public.cargo_waybill_owner_v1(p_actor,p_tracking)->>'booked') is distinct from 'true'
      then return null; end if;
    label_kind:=parcel.kind;
    arrived:=parcel.erbil_scanned_at;
    if parcel.packed_carton_id is not null then
      select * into outer_box from public.cargo_packed_cartons
        where id=parcel.packed_carton_id and reopened_at is null;
      if not found or not (parcel.id=any(outer_box.member_ids))
        or outer_box.erbil_scanned_at is distinct from arrived then return null; end if;
    end if;
  else
    select * into outer_box from public.cargo_packed_cartons where code=p_tracking and reopened_at is null;
    if not found then return null; end if;
    label_kind:='packed';
    arrived:=outer_box.erbil_scanned_at;
  end if;
  select * into target from public.cargo_load_items
    where id=coalesce(parcel.item_id,outer_box.item_id) and not registered_in_erbil;
  if not found or (target.directory_customer_id is null and nullif(btrim(target.customer_label),'') is null)
    or (parcel.id is not null and (parcel.load_id<>target.load_id
      or parcel.directory_customer_id is distinct from target.directory_customer_id
      or parcel.gc_code is distinct from target.gc_code))
    or (outer_box.id is not null and (outer_box.load_id<>target.load_id
      or outer_box.directory_customer_id is distinct from target.directory_customer_id
      or outer_box.gc_code is distinct from target.gc_code or not (target.id=any(outer_box.item_ids))))
    then return null; end if;
  select * into trip from public.cargo_loads where id=target.load_id and not registered_in_erbil;
  if not found then return null; end if;

  -- Names are not identifiers. For a name-only booking use just its own line.
  -- For accounts restrict every line to this load AND the same directory ID.
  with lines as materialized (
    select i.id,i.item_type,i.gc_code,i.directory_customer_id,r.expected,r.registered,
      r.registered+r.packed_parcels-r.packed_cartons as labelled,
      coalesce(i.boxes,0)+coalesce(i.pieces,0) as declared
    from public.cargo_load_items i join public.gc_erbil_receipt_lines r on r.id=i.id and r.load_id=trip.id
    where i.load_id=trip.id and not i.registered_in_erbil and
      (i.id=target.id or i.directory_customer_id=target.directory_customer_id)
  ), labels as materialized (
    select p.tracking_number as code,p.kind,i.item_type,p.erbil_scanned_at as stamp,
      b.code as outer_code,b.parcel_count as members,
      p.load_id=trip.id and p.directory_customer_id is not distinct from i.directory_customer_id
        and p.gc_code is not distinct from i.gc_code
        and i.gc_code is not distinct from target.gc_code
        and (p.packed_carton_id is null or (b.id is not null and b.reopened_at is null
          and b.load_id=trip.id and b.directory_customer_id=i.directory_customer_id
          and b.gc_code=i.gc_code and p.id=any(b.member_ids) and i.id=any(b.item_ids)
          and b.erbil_scanned_at is not distinct from p.erbil_scanned_at)) as valid
    from lines i join public.cargo_parcels p on p.item_id=i.id
    left join public.cargo_packed_cartons b on b.id=p.packed_carton_id
  ), pending as materialized (
    select code,kind,item_type,outer_code from labels where stamp is null
      and (term='' or strpos(code,term)>0 or strpos(outer_code,term)>0)
  ), page as (
    select * from pending order by code limit 25 offset p_skip
  )
  select jsonb_build_object(
    'tracking',p_tracking,'kind',label_kind,'received_at',arrived,'outer_code',outer_box.code,
    'load_id',trip.id,'load_code',trip.load_code,'origin',coalesce(trip.origin,'dubai'),'status',trip.status,
    'item_id',target.id,'gc_code',target.gc_code,'customer_label',target.customer_label,
    'item_type',target.item_type,'scope',case when target.directory_customer_id is null then 'line' else 'customer' end,
    'total',count(*),'scanned',count(stamp),'missing',count(*)-count(stamp),
    'unlabelled',(select coalesce(sum(greatest(0,expected-registered)),0) from lines),
    -- Some historical lines count contents as pieces. Flag a discrepancy
    -- for review without inventing tracking numbers or counting it twice.
    'unknown',(select count(*) from lines i where i.expected=0 or
      (i.registered=i.expected and i.declared>i.labelled)),
    'skip',p_skip,'find',term,'matches',(select count(*) from pending),
    'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.code) from page r),'[]'::jsonb),
    'checked_at',statement_timestamp())
  into report from labels
  having count(*)>0 and bool_and(valid is true)
    and (outer_box.id is null or count(*) filter(where outer_code=outer_box.code)=outer_box.parcel_count)
    and not exists (select 1 from labels where outer_code is not null
                    group by outer_code having count(*)<>min(members));
  return report;
end $$;
revoke all on function public.gc_erbil_tracking_v1(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.gc_erbil_tracking_v1(uuid,text,text,integer) to service_role;
commit;
