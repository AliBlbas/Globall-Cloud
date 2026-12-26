-- A package can be with a local carrier before the recipient confirms delivery.
-- Keep the receipt history intact. A return closes custody and restores the line.
create view public.gc_erbil_stock_lines with (security_invoker = true) as
select r.* from public.gc_erbil_receipt_lines r
where r.delivered_at is null
  and not exists (
    select 1 from public.gc_iraq_members m
    where m.item_id = r.id and m.result_id is null
  );

revoke all on public.gc_erbil_stock_lines from public, anon, authenticated, service_role;
grant select on public.gc_erbil_stock_lines to service_role;

-- A mixed carton counts once while at least one scanned, undelivered
-- member is physically in Erbil, even when the original anchor has left.
-- Apply the same custody rule directly to the parcels so the totals query
-- doesn't run the full receipt aggregation again for each line.
create or replace view public.gc_erbil_stock_totals with (security_invoker = true) as
select t.load_id, t.lines, t.cartons_expected, t.cartons_in_erbil,
       t.carton_lines_complete, t.carton_lines_unknown,
       (
         select count(*) filter (where p.packed_carton_id is null)
                + count(distinct p.packed_carton_id)
         from public.cargo_parcels p
         join public.cargo_load_items i on i.id = p.item_id and i.load_id = p.load_id
         where p.load_id = t.load_id and p.erbil_scanned_at is not null and p.delivered_at is null
           and i.delivered_at is null
           and not exists (
             select 1 from public.gc_iraq_members m
             where m.item_id = i.id and m.result_id is null
           )
       ) as stock_cartons
from public.gc_erbil_load_totals t;
