-- The portal gets one yes/no signal alongside the customer's own current
-- instruction. No stock notes, staff identities, or other customer records.
-- A physical release applies to the whole group, not one measured line.
create view public.gc_erbil_portal_release_v1 with (security_invoker=true) as
select p.customer_id, p.item_id, i.load_id, p.mode, p.carrier, p.tracking,
       p.transit, p.sent_at, p.finished_at,
       (p.mode in ('pickup','forward') and p.transit is null and exists (
         select 1 from public.gc_erbil_handover_batches_v1 b
          where b.load_id=i.load_id and p.item_id=any(b.items) and b.stage='ready'
       )) as warehouse_ready
from public.gc_erbil_portal_v1 p
join public.cargo_load_items i on i.id=p.item_id and i.directory_customer_id=p.customer_id;

revoke all on public.gc_erbil_portal_release_v1 from public, anon, authenticated, service_role;
grant select on public.gc_erbil_portal_release_v1 to service_role;
