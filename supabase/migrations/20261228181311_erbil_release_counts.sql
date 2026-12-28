-- One decision per customer and arrived load. Use the same physical and
-- current-instruction checks as the Erbil desk. A weigh-in alone cannot
-- establish a handover. Do not expose addresses or the customer directory.
create view public.gc_erbil_handover_batches_v1 with (security_invoker = true) as
select b.load_id, b.item_id, b.items, b.lines,
  case
    when b.assigned then 'assigned'
    when b.held then 'held'
    when b.ready is not true then 'incomplete'
    when exists (
      select 1
      from public.cargo_parcels p
      cross join lateral (values (p.id), (p.packed_carton_id)) u(unit_id)
      where p.item_id = any(b.items) and p.load_id = b.load_id and u.unit_id is not null
        and (select e.kind from public.gc_stock_events e
             where e.parcel_id = u.unit_id and e.depot = 'hawler' and e.kind <> 'move'
             order by e.created_at desc, e.id desc limit 1) in ('hold', 'damage')
    ) then 'blocked'
    -- An unlabelled, manually received walk-in is still handled by the
    -- existing desk procedure. Never count it as a verified scan.
    when b.expected <= 0 or b.scanned <> b.expected then 'manual'
    when b.request_id is null then 'decision'
    else 'ready'
  end as stage
from public.gc_erbil_batches_v1 b;

-- Only row counts cross the service boundary on the two dashboards.
create view public.gc_erbil_handover_totals_v1 with (security_invoker = true) as
select load_id,
  coalesce(sum(lines) filter (where stage = 'ready'), 0)::integer as ready_lines,
  coalesce(sum(lines) filter (where stage = 'decision'), 0)::integer as decision_lines,
  coalesce(sum(lines) filter (where stage = 'held'), 0)::integer as held_lines,
  coalesce(sum(lines) filter (where stage = 'assigned'), 0)::integer as assigned_lines,
  coalesce(sum(lines) filter (where stage in ('incomplete','manual','blocked')), 0)::integer as review_lines
from (
  -- Resolve the parcel checks once per batch, before counting each stage.
  select load_id, stage, sum(lines) as lines
  from public.gc_erbil_handover_batches_v1
  group by load_id, stage
) as grouped
group by load_id;

revoke all on public.gc_erbil_handover_batches_v1, public.gc_erbil_handover_totals_v1 from public, anon, authenticated, service_role;
grant select on public.gc_erbil_handover_batches_v1, public.gc_erbil_handover_totals_v1 to service_role;
