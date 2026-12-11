DO $migration$
DECLARE
  t record;
  v_authenticated_oid oid;
BEGIN
  SELECT oid INTO v_authenticated_oid FROM pg_roles WHERE rolname = 'authenticated';

  IF v_authenticated_oid IS NULL THEN
    RAISE EXCEPTION 'authenticated role not found';
  END IF;

  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity
      AND EXISTS (
        SELECT 1
        FROM pg_policy p
        WHERE p.polrelid = c.oid
          AND (p.polroles @> ARRAY[v_authenticated_oid]::oid[] OR p.polroles @> ARRAY[0::oid])
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_policy p
        WHERE p.polrelid = c.oid
          AND p.polname = 'gc_block_anonymous'
      )
  LOOP
    EXECUTE format(
      'CREATE POLICY %I ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT private.is_real_authenticated_session())) WITH CHECK ((SELECT private.is_real_authenticated_session()))',
      'gc_block_anonymous', 'public', t.relname
    );
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'storage'
      AND c.relname = 'objects'
      AND p.polname = 'gc_storage_block_anonymous'
  ) THEN
    CREATE POLICY gc_storage_block_anonymous
      ON storage.objects
      AS RESTRICTIVE
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_real_authenticated_session()))
      WITH CHECK ((SELECT private.is_real_authenticated_session()));
  END IF;
END
$migration$;

ALTER FUNCTION private.is_real_authenticated_session() SET search_path = pg_catalog;
ALTER FUNCTION private.is_admin() SET search_path = pg_catalog;
ALTER FUNCTION private.is_staff() SET search_path = pg_catalog;
ALTER FUNCTION private.is_super_admin() SET search_path = pg_catalog;
ALTER FUNCTION public.set_shipment_invoice_print_details(
  uuid, text, text, integer, integer, text, text
) SET search_path = pg_catalog;
