-- The owner's new map link for the Dubai warehouse, 25 December 2026. Everything else about the place stays.
update public.gc_warehouse_addresses set map_url = 'https://maps.app.goo.gl/vbaY2AGZgQGQ3XNR9', updated_at = now()
where id = 'dubai';
