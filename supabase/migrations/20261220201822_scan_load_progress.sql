-- Keep the Erbil scanner response bounded. Count the whole load on one
-- snapshot, including loose pieces, unlabelled boxes and partially scanned
-- items. Only the scanned item's first 60 missing codes leave PostgreSQL.
-- The edge function authorizes the branch and obtains both IDs from the
-- existing, atomic cargo_erbil_scan_v1 action, never from a client's filter.
create function public.gc_scan_load_progress(p_load_id uuid, p_item_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with items as (
    select i.id,
      count(p.id) as registered,
      count(p.erbil_scanned_at) as scanned,
      count(p.delivered_at) as delivered,
      greatest(coalesce(nullif(i.boxes, 0), count(p.id)), count(p.erbil_scanned_at)) as expected
    from public.cargo_load_items i
    left join public.cargo_parcels p on p.load_id = i.load_id and p.item_id = i.id
    where i.load_id = p_load_id
    group by i.id, i.boxes
  ), totals as (
    select count(*) as lines,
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
      'lines', t.lines, 'lines_complete', t.lines_complete, 'expected', t.expected,
      'in_erbil', t.scanned, 'missing', t.expected - t.scanned
    )
  )
  from items i cross join totals t
  where i.id = p_item_id;
$$;

revoke all on function public.gc_scan_load_progress(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.gc_scan_load_progress(uuid, uuid) to service_role;
