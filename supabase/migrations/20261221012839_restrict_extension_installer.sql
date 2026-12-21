-- supabase-dbdev 0.0.5 is a non-relocatable pg_tle package. Keep the installed
-- extension intact. Deny EXECUTE even if schema access changes in a future restore.
do $gc_restrict_installer$
begin
  if to_regprocedure('dbdev.install(text,text,text)') is not null then
    revoke execute on function dbdev.install(text,text,text) from public,anon,authenticated,service_role;
    if exists (select from pg_catalog.pg_roles r where r.rolname in ('anon','authenticated','service_role')
        and has_function_privilege(r.oid,'dbdev.install(text,text,text)','EXECUTE'))
      then raise exception 'Installer permission still granted'; end if;
  end if;
end
$gc_restrict_installer$;
