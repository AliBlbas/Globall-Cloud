-- Transport arrival, line weighing and verified carton receipts are separate.
-- Keep the transport and finance contracts. A manual arrival does not confirm
-- any barcode. Count every distinct registered code, even on a mixed line
-- with more waybills than declared boxes. No historical receipt is rewritten.
create view public.gc_erbil_receipt_lines with (security_invoker = true) as
  select i.*, greatest(coalesce(i.boxes, 0), p.registered) as expected,
    p.registered, p.scanned, p.delivered
  from public.cargo_load_items i
  cross join lateral (
    select count(*) as registered, count(erbil_scanned_at) as scanned, count(delivered_at) as delivered
    from public.cargo_parcels where item_id = i.id and load_id = i.load_id
  ) p;

-- Keep the existing list query bounded to one aggregate per requested load.
create view public.gc_erbil_load_totals with (security_invoker = true) as
  select t.*, p.cartons_expected, p.cartons_registered, p.cartons_in_erbil,
    p.cartons_delivered, p.carton_lines_complete, p.carton_lines_unknown
  from public.cargo_load_totals t cross join lateral (
    select sum(expected)::bigint as cartons_expected, sum(registered)::bigint as cartons_registered,
      sum(scanned)::bigint as cartons_in_erbil, sum(delivered)::bigint as cartons_delivered,
      count(*) filter (where expected > 0 and scanned = expected) as carton_lines_complete,
      count(*) filter (where expected = 0) as carton_lines_unknown
    from public.gc_erbil_receipt_lines where load_id = t.load_id
  ) p;

revoke all on public.gc_erbil_receipt_lines, public.gc_erbil_load_totals from public, anon, authenticated, service_role;
grant select on public.gc_erbil_receipt_lines, public.gc_erbil_load_totals to service_role;

-- Share the same target with lists and detail. Retain the existing RPC shape
-- and limit the payload to 60 outstanding labels on the one scanned line.
create or replace function public.gc_scan_load_progress(p_load_id uuid, p_item_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with items as (
    select id, expected, registered, scanned, delivered
    from public.gc_erbil_receipt_lines
    where load_id = p_load_id
  ), totals as (
    select count(*) as lines,
      count(*) filter (where expected = 0) as lines_unknown,
      count(*) filter (where expected > 0 and scanned >= expected) as lines_complete,
      sum(expected) as expected,
      sum(scanned) as scanned
    from items
  ), waiting as (
    select p.tracking_number, p.kind, p.carton_no, p.carton_total, p.created_at, p.id
    from public.cargo_parcels p
    where p.load_id = p_load_id and p.item_id = p_item_id and p.erbil_scanned_at is null
    order by p.created_at, p.id
    limit 60
  )
  select jsonb_build_object(
    'cartons', jsonb_build_object(
      'expected', i.expected, 'registered', i.registered, 'in_erbil', i.scanned,
      'delivered', i.delivered, 'missing', i.expected - i.scanned,
      'unlabelled', greatest(0, i.expected - i.registered),
      'complete', i.expected > 0 and i.scanned >= i.expected,
      'not_scanned', coalesce((
        select jsonb_agg(jsonb_build_object(
          'code', w.tracking_number, 'kind', case when w.kind = 'sticker' then 'sticker' else 'carrier' end,
          'carton_no', w.carton_no, 'carton_total', w.carton_total
        ) order by w.created_at, w.id) from waiting w
      ), '[]'::jsonb)
    ),
    'load_cartons', jsonb_build_object(
      'lines', t.lines, 'lines_complete', t.lines_complete, 'lines_unknown', t.lines_unknown, 'expected', t.expected,
      'in_erbil', t.scanned, 'missing', t.expected - t.scanned
    )
  )
  from items i cross join totals t
  where i.id = p_item_id;
$$;

revoke all on function public.gc_scan_load_progress(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.gc_scan_load_progress(uuid, uuid) to service_role;

-- One operation per scan. The load on screen is a guard, never a destination.
-- Hold both rows across the decision and write. Recheck the actual parcel and
-- load on confirmation, including a later retry after loss of connectivity.
create function public.cargo_erbil_scan_v2(
  p_tracking text, p_actor uuid, p_expected_load uuid,
  p_confirmed_load uuid, p_confirmed_parcel uuid
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  parcel public.cargo_parcels;
  shipment public.cargo_loads;
  line public.cargo_load_items;
  expected_code text;
  first_scan boolean;
  just_arrived boolean;
  progress jsonb;
begin
  if p_actor is null or (p_confirmed_load is null) <> (p_confirmed_parcel is null)
    or (p_confirmed_load is not null and (p_expected_load is null or p_expected_load = p_confirmed_load)) then
    raise exception 'cargo_invalid_confirmation' using errcode = '22023';
  end if;
  select * into parcel from public.cargo_parcels where tracking_number = p_tracking for update;
  if not found then raise exception 'cargo_parcel_not_found' using errcode = 'P0002'; end if;
  select * into shipment from public.cargo_loads where id = parcel.load_id for update;
  if not found then raise exception 'cargo_parcel_not_found' using errcode = 'P0002'; end if;
  if shipment.status = 'closed' then raise exception 'cargo_load_closed' using errcode = 'P0001'; end if;
  if shipment.status not in ('shipped','arrived') then raise exception 'cargo_load_not_shipped' using errcode = 'P0001'; end if;
  select * into line from public.cargo_load_items where id = parcel.item_id and load_id = shipment.id;
  if not found then raise exception 'cargo_parcel_not_found' using errcode = 'P0002'; end if;

  if p_confirmed_load is not null and (shipment.id <> p_confirmed_load or parcel.id <> p_confirmed_parcel) then
    raise exception 'cargo_confirmation_changed' using errcode = 'P0001';
  end if;
  if p_expected_load is not null and shipment.id <> p_expected_load and p_confirmed_load is null then
    select load_code into expected_code from public.cargo_loads where id = p_expected_load;
    if not found then raise exception 'cargo_confirmation_changed' using errcode = 'P0001'; end if;
    return jsonb_build_object('confirmation_required', true, 'tracking_number', parcel.tracking_number,
      'parcel_id', parcel.id, 'expected_load', jsonb_build_object('id', p_expected_load, 'load_code', expected_code),
      'actual_load', jsonb_build_object('id', shipment.id, 'load_code', shipment.load_code));
  end if;

  first_scan := parcel.erbil_scanned_at is null;
  just_arrived := first_scan and shipment.status = 'shipped';
  if first_scan then
    update public.cargo_parcels set erbil_scanned_at = now(), erbil_scanned_by = p_actor
      where id = parcel.id returning * into parcel;
    if just_arrived then
      update public.cargo_loads set status = 'arrived', arrived_at = coalesce(arrived_at, now()), updated_by = p_actor
        where id = shipment.id returning * into shipment;
    end if;
  end if;
  progress := public.gc_scan_load_progress(shipment.id, line.id);
  if progress is null then raise exception 'cargo_receipt_progress_missing'; end if;
  return progress || jsonb_build_object(
    'parcel_id', parcel.id, 'tracking_number', parcel.tracking_number, 'kind', parcel.kind,
    'carton_no', parcel.carton_no, 'carton_total', parcel.carton_total, 'first_scan', first_scan,
    'erbil_scanned_at', parcel.erbil_scanned_at, 'transport_arrived', just_arrived,
    'load', to_jsonb(shipment), 'item', to_jsonb(line));
end;
$$;
revoke all on function public.cargo_erbil_scan_v2(text,uuid,uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.cargo_erbil_scan_v2(text,uuid,uuid,uuid,uuid) to service_role;
