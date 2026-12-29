-- Read-only metadata for the hosted extension advisory. No customer rows,
-- credentials or function bodies. Run with the usual database operator role.
with package as (
  select e.oid, e.extversion, e.extnamespace, e.extowner, e.extrelocatable,
         to_regnamespace('dbdev') as installer_schema,
         to_regprocedure('dbdev.install(text,text,text)') as installer
  from pg_catalog.pg_extension e where e.extname = 'supabase-dbdev'
), members as (
  select d.classid, d.objid, p.installer_schema, p.installer
  from package p join pg_catalog.pg_depend d
    on d.refclassid='pg_extension'::regclass and d.refobjid=p.oid and d.deptype='e'
), api as (
  select oid from pg_catalog.pg_roles
  where rolname in ('anon','authenticated','authenticator','service_role')
)
select p.extversion as version, n.nspname as registered_in,
       p.extrelocatable as supports_set_schema,
       pg_has_role(p.extowner,'USAGE') as operator_has_owner_rights,
       (select count(*)=2 and bool_and(
          (classid='pg_namespace'::regclass and objid=installer_schema)
          or (classid='pg_proc'::regclass and objid=installer)
        ) from members) as expected_members,
       f.prosecdef is false as installer_invoker,
       (select count(*)=4 and bool_and(
          has_schema_privilege(api.oid,p.installer_schema,'USAGE') is false
          and has_function_privilege(api.oid,p.installer,'EXECUTE') is false
        ) from api) as api_access_blocked
from package p
join pg_catalog.pg_namespace n on n.oid=p.extnamespace
left join pg_catalog.pg_proc f on f.oid=p.installer and f.pronamespace=p.installer_schema;
