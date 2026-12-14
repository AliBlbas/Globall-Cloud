-- Writes outbound.sql for one backup set. Run with:
--   psql "$SUPABASE_DB_URL" -X -At -v ON_ERROR_STOP=1 -f scripts/backup/outbound.sql -o outbound.sql
--
-- A REFERENCE file, never applied by the restore tools: every line it writes
-- is an SQL comment. It records what makes the database talk to the outside
-- world (database webhooks, scheduled pg_cron jobs, Vault secret names), so an
-- operator can switch those back on by hand after a real restore, once the
-- restored database is meant to act as production again.
-- Vault secret VALUES are never read; only their names and descriptions.

\set QUIET on
select case when to_regclass('cron.job') is null then false else has_table_privilege('cron.job', 'select') end as gc_has_cron,
       case when to_regclass('vault.secrets') is null then false else has_column_privilege('vault.secrets', 'name', 'select') and has_column_privilege('vault.secrets', 'description', 'select') end as gc_has_vault
\gset
\set QUIET off

select concat_ws(E'\n',
  '-- Globall Cloud backup: outbound connections (REFERENCE ONLY; every line is commented out on purpose).',
  '-- pg_cron jobs come back SWITCHED OFF through extras.sql. Webhooks and Vault secrets are re-created by hand.',
  '',
  '-- Database webhooks on auth/storage tables (supabase_functions.http_request):',
  coalesce((
    select string_agg('-- ' || replace(pg_get_triggerdef(t.oid), E'\n', E'\n-- ') || ';', E'\n' order by n.nspname, c.relname, t.tgname)
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc f on f.oid = t.tgfoid
    join pg_namespace fn on fn.oid = f.pronamespace
    where n.nspname in ('auth', 'storage') and not t.tgisinternal and fn.nspname = 'supabase_functions'
  ), '-- (none)')
);

\if :gc_has_cron
select concat_ws(E'\n',
  '',
  '-- pg_cron jobs as they were (extras.sql already makes them again, switched off):',
  coalesce((
    select string_agg(
      replace(format('-- select cron.schedule(%L, %L, %L);%s', coalesce(j.jobname, 'job-' || j.jobid), j.schedule, j.command, case when j.active then '' else '  -- was inactive' end), E'\n', E'\n-- ')
        , E'\n' order by j.jobid)
    from cron.job j
  ), '-- (none)')
);
\endif

\if :gc_has_vault
select concat_ws(E'\n',
  '',
  '-- Vault secrets the database uses. Their values are NOT in the backup; add them again by hand:',
  coalesce((
    select string_agg(replace('-- ' || s.name || coalesce(' — ' || nullif(s.description, ''), ''), E'\n', ' '), E'\n' order by s.name)
    from vault.secrets s
  ), '-- (none)')
);
\endif
