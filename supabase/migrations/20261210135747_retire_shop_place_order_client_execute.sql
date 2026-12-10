-- The customer shop is retired: /shop* and /payment-checkout* redirect to /#auth,
-- shop_orders has 0 rows ever, and no live page calls shop_place_order.
-- Close the SECURITY DEFINER RPC to signed-in clients. Data, tables and RLS stay intact.
-- To reopen the shop, run:
--   GRANT EXECUTE ON FUNCTION public.shop_place_order(jsonb, text, text, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.shop_place_order(jsonb, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_place_order(jsonb, text, text, text, text) TO service_role;
