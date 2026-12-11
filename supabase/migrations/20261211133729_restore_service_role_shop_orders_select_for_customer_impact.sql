-- The shop module is retired and currently has zero orders, but Super Admin's
-- customer-impact guard still checks it before safely allowing a customer purge.
-- Restore only server-side read access; anon and authenticated privileges are unchanged.
GRANT SELECT ON TABLE public.shop_orders TO service_role;
