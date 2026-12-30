-- The Erbil operator can identify a parcel before check-in. Only an
-- origin booking or an explicitly reviewed origin photo can establish a
-- match. This never receives a carton, signs a photo or sends a notice.
begin;
set local lock_timeout = '3s';

create function public.cargo_waybill_owner_v1(p_actor uuid, p_tracking text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if not exists (
    select 1 from public.staff s where s.id=p_actor and s.is_active and (
      s.role in ('admin','super_admin','warehouse_erbil')
      or (s.role in ('warehouse','operations')
          and lower(btrim(coalesce(s.branch,'all'))) in ('','all','erbil','hawler'))
    )
  ) then raise exception 'cargo_invalid_staff'; end if;
  if p_tracking is null or p_tracking !~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$'
    then raise exception 'cargo_photo_invalid'; end if;

  -- More pictures of the same number are fine. A stale reference to a
  -- different line must never result in guessing the owner.
  with candidates as (
    select p.item_id, true as booked,
      p.load_id=i.load_id and p.directory_customer_id is not distinct from i.directory_customer_id as matches
    from public.cargo_parcels p
    join public.cargo_load_items i on i.id=p.item_id
    where p.tracking_number=p_tracking and p.kind='carrier'
    union all
    select w.item_id, false, true
    from gc_receiving.photo_waybills w
    join public.cargo_load_items i on i.id=w.item_id
    where w.reference=p_tracking and exists (
      select 1 from jsonb_array_elements(i.dubai_photos) f
      where coalesce(f->>'path',f#>>'{}')=w.path
    )
  ), single_line as (
    select item_id, bool_or(booked) as booked from candidates
    group by item_id having bool_and(matches) and (select count(distinct item_id) from candidates)=1
  )
  select jsonb_build_object(
    'tracking',p_tracking,'gc_code',i.gc_code,'customer_label',i.customer_label,
    'item_type',i.item_type,'load_code',l.load_code,'origin',coalesce(l.origin,'dubai'),
    'booked',c.booked
  ) into result
  from single_line c join public.cargo_load_items i on i.id=c.item_id
  join public.cargo_loads l on l.id=i.load_id
  where not coalesce(i.registered_in_erbil, false);
  return result;
end;
$$;

revoke all on function public.cargo_waybill_owner_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.cargo_waybill_owner_v1(uuid,text) to service_role;
commit;
