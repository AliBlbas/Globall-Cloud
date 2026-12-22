-- The delivery ledger includes historical handovers without a receipt scan.
-- Count what is in Erbil directly. A mixed carton remains one physical unit
-- until its last product line leaves, irrespective of the anchor's status.
create view public.gc_erbil_stock_totals with (security_invoker = true) as
select t.load_id, t.lines, t.cartons_expected, t.cartons_in_erbil,
       t.carton_lines_complete, t.carton_lines_unknown,
       (
         select count(*) filter (where p.packed_carton_id is null)
                + count(distinct p.packed_carton_id)
         from public.cargo_parcels p
         join public.cargo_load_items i on i.id = p.item_id and i.load_id = p.load_id
         where p.load_id = t.load_id and p.erbil_scanned_at is not null
           and p.delivered_at is null and i.delivered_at is null
       ) as stock_cartons
from public.gc_erbil_load_totals t;

revoke all on public.gc_erbil_stock_totals from public, anon, authenticated, service_role;
grant select on public.gc_erbil_stock_totals to service_role;
