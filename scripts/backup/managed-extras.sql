-- Writes extras.sql for one backup set. Run with:
--   psql "$SUPABASE_DB_URL" -X -At -v ON_ERROR_STOP=1 -f scripts/backup/managed-extras.sql -o extras.sql
--
-- `supabase db dump` skips the Supabase-managed schemas (auth, storage, ...)
-- and anything an extension owns, but three kinds of object there belong to
-- this app and must come back after a restore:
--   * Row Level Security policies on auth/storage tables (who may read or
--     upload which file),
--   * triggers on auth/storage tables that call the app's own functions
--     (for example linking a new login to its customer record), and
--   * scheduled pg_cron jobs. On Supabase the postgres role may read cron.job
--     but not write it, so each job is made again through pg_cron's own
--     functions, SWITCHED OFF: a restored copy must never call live services
--     until someone decides it is production.
-- Database webhooks (functions in supabase_functions) call live services, so
-- they are left to outbound.sql, which is never applied automatically.
-- Only catalog metadata and job definitions are read here, never app rows.

\set QUIET on
select case when to_regclass('cron.job') is null then false else has_table_privilege('cron.job', 'select') end as gc_has_cron
\gset
\set QUIET off

with rls as (
  select n.nspname, c.relname,
    format(
      'DO $gc$ BEGIN IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = %L::regclass) THEN ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY; END IF; END $gc$;',
      format('%I.%I', n.nspname, c.relname), n.nspname, c.relname
    ) as stmt
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('auth', 'storage') and c.relkind in ('r', 'p') and c.relrowsecurity
    and exists (select 1 from pg_policy p where p.polrelid = c.oid)
),
policies as (
  select n.nspname, c.relname, p.polname,
    format('DROP POLICY IF EXISTS %I ON %I.%I;', p.polname, n.nspname, c.relname) || E'\n' ||
    format('CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s%s%s;',
      p.polname, n.nspname, c.relname,
      case when p.polpermissive then 'PERMISSIVE' else 'RESTRICTIVE' end,
      case p.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT' when 'w' then 'UPDATE' when 'd' then 'DELETE' else 'ALL' end,
      case when p.polroles = '{0}'::oid[] then 'public'
           else (select string_agg(quote_ident(r.rolname), ', ' order by r.rolname) from pg_roles r where r.oid = any (p.polroles)) end,
      case when p.polqual is not null then ' USING (' || pg_get_expr(p.polqual, p.polrelid) || ')' else '' end,
      case when p.polwithcheck is not null then ' WITH CHECK (' || pg_get_expr(p.polwithcheck, p.polrelid) || ')' else '' end
    ) as stmt
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('auth', 'storage')
),
triggers as (
  select n.nspname, c.relname, t.tgname,
    format('DROP TRIGGER IF EXISTS %I ON %I.%I;', t.tgname, n.nspname, c.relname) || E'\n' ||
    pg_get_triggerdef(t.oid) || ';' ||
    case t.tgenabled
      when 'D' then E'\n' || format('ALTER TABLE %I.%I DISABLE TRIGGER %I;', n.nspname, c.relname, t.tgname)
      when 'R' then E'\n' || format('ALTER TABLE %I.%I ENABLE REPLICA TRIGGER %I;', n.nspname, c.relname, t.tgname)
      when 'A' then E'\n' || format('ALTER TABLE %I.%I ENABLE ALWAYS TRIGGER %I;', n.nspname, c.relname, t.tgname)
      else '' end as stmt
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_proc f on f.oid = t.tgfoid
  join pg_namespace fn on fn.oid = f.pronamespace
  where n.nspname in ('auth', 'storage') and not t.tgisinternal
    and fn.nspname not in ('auth', 'storage', 'supabase_functions')
)
select concat_ws(E'\n\n',
  '-- Globall Cloud backup: auth/storage policies and triggers that supabase db dump leaves out.',
  '-- Applied by `node scripts/backup/cli.mjs restore-db` after roles.sql, schema.sql and data.sql.',
  (select string_agg(stmt, E'\n' order by nspname, relname) from rls),
  (select string_agg(stmt, E'\n\n' order by nspname, relname, polname) from policies),
  (select string_agg(stmt, E'\n\n' order by nspname, relname, tgname) from triggers)
);

\if :gc_has_cron
select concat_ws(E'\n',
  '',
  '-- pg_cron jobs, made again SWITCHED OFF. Switch one on by hand once this database is production:',
  '--   select cron.alter_job(jobid, active := true) from cron.job where jobname = ''<name>'';',
  coalesce((
    select string_agg(
      format('SELECT cron.alter_job(cron.schedule(%s), database := nullif(%L, current_database()), active := false);%s%s',
        case when j.jobname is null then format('%L, %L', j.schedule, j.command)
             else format('%L, %L, %L', j.jobname, j.schedule, j.command) end,
        j.database,
        case when j.active then '' else '  -- was switched off in production too' end,
        case when j.username = current_user then '' else format('  -- ran as %s in production', j.username) end),
      E'\n' order by j.jobid)
    from cron.job j
  ), '-- (no pg_cron jobs)')
);
\endif

select '-- end of extras';
