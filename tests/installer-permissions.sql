-- Do not install a package. Use an inert, local SQL routine to test the grants.
\ir support/staff-fixture.sql
\ir ../supabase/migrations/20261221012839_restrict_extension_installer.sql
create schema dbdev;
create function dbdev.install(text,text,text) returns integer language sql as $$ select 1 $$;
grant execute on function dbdev.install(text,text,text) to public,anon,authenticated,service_role;
\ir ../supabase/migrations/20261221012839_restrict_extension_installer.sql
select fixture.check_ok(not has_function_privilege(r,'dbdev.install(text,text,text)','EXECUTE'),'no installer access for '||r)
 from unnest(array['anon','authenticated','service_role'])r;
select fixture.check_ok(has_function_privilege(current_user,'dbdev.install(text,text,text)','EXECUTE'),'database owner retains management');
rollback;
