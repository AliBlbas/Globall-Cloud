-- Only read the installed package wrapper. Never call the package manager,
-- fetch code from the network, or run a stored function to obtain the body.
-- Output is private, like the schema dump. pg_dump does not export pgtle.
SELECT json_build_object(
  'version', e.extversion,
  'schema', ns.nspname,
  'source', encode(convert_to(p.prosrc, 'UTF8'), 'hex')
)
FROM pg_catalog.pg_extension AS e
JOIN pg_catalog.pg_namespace AS ns ON ns.oid = e.extnamespace
LEFT JOIN pg_catalog.pg_namespace AS tle ON tle.nspname = 'pgtle'
LEFT JOIN pg_catalog.pg_proc AS p ON p.pronamespace = tle.oid
    AND p.proname = 'supabase-dbdev--' || e.extversion || '.sql'
    AND p.pronargs = 0 AND p.prorettype = 'text'::regtype
WHERE e.extname = 'supabase-dbdev';
