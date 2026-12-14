-- The camera scan that received each parcel.
--
-- At the origin, one customer's many parcels are received in one camera scan
-- (bulk receive), and the scan ends with one summary for the customer. Each
-- parcel now keeps the id of the scan that received it, so:
--   * the summary counts exactly the parcels received in that scan, and
--   * when the answer to a parcel is lost and the phone sends it again, the
--     server can say whether the parcel it already has was received in this
--     same scan (the lost answer) or before (another scan, or one by one).
-- Null for parcels received one by one, and for parcels received before this.
--
-- cargo_receive_line_v2 takes the scan id as a new last argument with a null
-- default, so a call without it works as before. The old signature is dropped
-- in the same transaction, so no call ever has two functions to choose from.

begin;

alter table public.cargo_parcels add column if not exists receive_session uuid;
comment on column public.cargo_parcels.receive_session is
  'The camera scan (bulk receive session) that received this parcel; null when it was received one by one.';

drop function if exists public.cargo_receive_line_v2(uuid, uuid, text, text, text, integer, integer, numeric, numeric, date, jsonb, numeric, uuid, text, text, text);

create function public.cargo_receive_line_v2(
  p_load_id uuid,
  p_customer_id uuid,
  p_gc_code text,
  p_label text,
  p_item_type text,
  p_boxes integer,
  p_pieces integer,
  p_dubai_weight_kg numeric,
  p_cbm numeric,
  p_received_on date,
  p_photos jsonb,
  p_rate_usd_per_kg numeric,
  p_actor uuid,
  p_tracking text,
  p_carrier text,
  p_read_method text,
  p_session uuid default null
)
returns setof public.cargo_load_items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_unit text;
  v_item public.cargo_load_items;
begin
  select l.status, l.billing_unit into v_status, v_unit
  from public.cargo_loads l where l.id = p_load_id for update;
  if v_status is null then
    raise exception 'cargo_load_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'receiving' then
    raise exception 'cargo_load_not_receiving' using errcode = 'P0001';
  end if;
  if p_tracking is not null and exists (
    select 1 from public.cargo_parcels p where p.tracking_number = p_tracking
  ) then
    raise exception 'cargo_parcel_duplicate' using errcode = 'P0001';
  end if;

  insert into public.cargo_load_items as i (
    load_id, directory_customer_id, gc_code, customer_label, item_type, boxes, pieces,
    dubai_weight_kg, cbm, billing_unit, rate_usd_per_kg, dubai_received_dates, dubai_photos,
    created_by, updated_by
  ) values (
    p_load_id, p_customer_id, p_gc_code, btrim(p_label), p_item_type, coalesce(p_boxes, 0), coalesce(p_pieces, 0),
    p_dubai_weight_kg, p_cbm, v_unit, p_rate_usd_per_kg,
    case when p_received_on is null then '{}'::date[] else array[p_received_on] end,
    coalesce(p_photos, '[]'::jsonb), p_actor, p_actor
  )
  on conflict (load_id, customer_key, item_type) do update set
    gc_code = coalesce(excluded.gc_code, i.gc_code),
    boxes = i.boxes + excluded.boxes,
    pieces = i.pieces + excluded.pieces,
    dubai_weight_kg = case
      when excluded.dubai_weight_kg is null then i.dubai_weight_kg
      else coalesce(i.dubai_weight_kg, 0) + excluded.dubai_weight_kg
    end,
    cbm = case
      when excluded.cbm is null then i.cbm
      else coalesce(i.cbm, 0) + excluded.cbm
    end,
    rate_usd_per_kg = coalesce(i.rate_usd_per_kg, excluded.rate_usd_per_kg),
    dubai_received_dates = (
      select coalesce(array_agg(distinct d order by d), '{}'::date[])
      from unnest(i.dubai_received_dates || excluded.dubai_received_dates) as d
    ),
    dubai_photos = i.dubai_photos || excluded.dubai_photos,
    updated_by = excluded.updated_by
  returning i.* into v_item;

  if p_tracking is not null then
    begin
      insert into public.cargo_parcels (
        tracking_number, carrier, load_id, item_id, directory_customer_id, gc_code,
        received_on, photo_path, read_method, created_by, receive_session
      ) values (
        p_tracking, nullif(btrim(coalesce(p_carrier, '')), ''), p_load_id, v_item.id, p_customer_id, p_gc_code,
        coalesce(p_received_on, current_date),
        case when jsonb_typeof(p_photos) = 'array' and jsonb_array_length(p_photos) > 0
          then left(coalesce(p_photos -> 0 ->> 'path', p_photos ->> 0), 300) else null end,
        coalesce(p_read_method, 'manual'), p_actor, p_session
      );
    exception when unique_violation then
      raise exception 'cargo_parcel_duplicate' using errcode = 'P0001';
    end;
  end if;

  return next v_item;
end;
$$;

revoke all on function public.cargo_receive_line_v2(uuid, uuid, text, text, text, integer, integer, numeric, numeric, date, jsonb, numeric, uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.cargo_receive_line_v2(uuid, uuid, text, text, text, integer, integer, numeric, numeric, date, jsonb, numeric, uuid, text, text, text, uuid) to service_role;

commit;
