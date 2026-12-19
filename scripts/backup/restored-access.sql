-- Catalog metadata only. Do not query any users, factors, appointments or audit
-- events and do not call a restored function. Return just one boolean.
with api(role_name) as (
  values ('anon'::name), ('authenticated'::name), ('service_role'::name)
), protected(relation_id) as (
  values ('private.gc_organization_owner'::regclass), ('private.gc_access_history'::regclass)
), routines(function_id, allow_authenticated, definer) as (
  values
    ('private.gc_appoint_owner(uuid,text,text)'::regprocedure, false, false),
    ('private.gc_withdraw_owner(uuid,text)'::regprocedure, false, false),
    ('private.gc_owner_state()'::regprocedure, false, false),
    ('private.gc_owner_control(text,uuid,timestamptz,text)'::regprocedure, true, true),
    ('public.gc_owner_control(text,uuid,timestamptz,text)'::regprocedure, true, false)
)
select (
  has_schema_privilege('authenticated','private','USAGE')
  and has_schema_privilege('authenticated','public','USAGE')
  and (select count(*)=2 and bool_and(c.relrowsecurity)
       from protected t join pg_catalog.pg_class c on c.oid=t.relation_id)
  and not exists (
    select 1 from api cross join protected
    where has_table_privilege(role_name,relation_id,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege(role_name,relation_id,'SELECT,INSERT,UPDATE,REFERENCES')
  )
  and not exists (
    select 1 from api
    where has_sequence_privilege(role_name,'private.gc_access_history_id_seq','USAGE,SELECT,UPDATE')
  )
  and (select count(*)=5 and bool_and(p.prosecdef = r.definer)
       from routines r join pg_catalog.pg_proc p on p.oid=r.function_id)
  and not exists (
    select 1 from api cross join routines
    where has_function_privilege(role_name,function_id,'EXECUTE')
      is distinct from (allow_authenticated and role_name='authenticated')
  )
) as gc_private_access_ok
\gset
-- The same query guards the schema transaction and the independent
-- read-only comparison. On unsafe permissions, stop before the data load.
\if :{?gc_applying_restore}
  \if :gc_private_access_ok
  \else
    do $gc_check$ begin
      raise exception 'Private review permissions did not survive the restore';
    end $gc_check$;
  \endif
\endif
\echo :gc_private_access_ok
