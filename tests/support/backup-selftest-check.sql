-- Checks for .github/workflows/backup-selftest.yml: run against the restored
-- copy; any difference from tests/support/backup-selftest-seed.sql stops it.
\set ON_ERROR_STOP on

do $check$
declare
  n bigint;
  t text;
begin
  if not exists (select 1 from pg_extension where extname='supabase-dbdev' and extversion='0.0.5'
      and extnamespace='extensions'::regnamespace)
      or dbdev.gc_selftest() is distinct from 'local-test' then
    raise exception 'the installed pg_tle package did not survive the round trip';
  end if;
  if exists (select 1 from private.gc_organization_owner)
      or has_function_privilege('anon','public.gc_owner_control(text,uuid,timestamptz,text)','execute')
      or has_function_privilege('service_role','public.gc_owner_control(text,uuid,timestamptz,text)','execute')
      or not has_function_privilege('authenticated','public.gc_owner_control(text,uuid,timestamptz,text)','execute')
      or public.gc_owner_control() is distinct from '{"state":"standard"}'::jsonb then
    raise exception 'restored review permissions do not match the empty fixture';
  end if;
  if exists (select 1 from private.gc_work_events)
      or has_function_privilege('anon','public.gc_work_queue(jsonb)','execute')
      or has_function_privilege('service_role','public.gc_work_queue(jsonb)','execute')
      or not has_function_privilege('authenticated','public.gc_work_queue(jsonb)','execute')
      or has_table_privilege('authenticated','private.gc_work_events','select,insert,update,delete') then
    raise exception 'restored work history or permissions differ from the empty fixture';
  end if;
  select count(*) into n from public.shipments;
  if n <> 250 then raise exception 'shipments: expected 250 rows, got %', n; end if;

  select count(*) into n from public.customer_directory;
  if n <> 1 then raise exception 'customer_directory: expected 1 row (the test login), got %', n; end if;

  select "note, with comma" into t from public."Globall Cloud" where id = 1;
  if t is distinct from E'tab\there, newline\nthere, back\\slash, كوردی' then raise exception 'the odd text did not survive the round trip'; end if;

  if not exists (select 1 from pg_trigger where tgname = 'on_auth_user_created_link' and tgrelid = 'auth.users'::regclass and tgenabled = 'O') then
    raise exception 'the trigger on auth.users was not restored';
  end if;
  if not exists (select 1 from pg_policy where polname = 'selftest owners read photos' and polrelid = 'storage.objects'::regclass) then
    raise exception 'the Storage policy was not restored';
  end if;
  if not exists (select 1 from pg_policy where polname = 'staff read shipments' and polrelid = 'public.shipments'::regclass) then
    raise exception 'the table policy was not restored';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.shipments'::regclass) then
    raise exception 'row level security is off on shipments';
  end if;

  select string_agg(jobname || ':' || active, ',') into t from cron.job;
  if t is distinct from 'selftest-nightly:false' then raise exception 'cron jobs: expected selftest-nightly kept but switched off, got %', t; end if;

  -- The next id is past the ones the backup already used (sequences restored).
  n := nextval(pg_get_serial_sequence('public.customer_directory', 'serial_no'));
  if n <= (select max(serial_no) from public.customer_directory) then raise exception 'sequences were not restored (next id %)', n; end if;
end
$check$;

select 'restored database matches the original';
