\ir support/erbil-fixture.sql
\ir support/owner-fixture.sql
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(:'gc_operations_access_ok'::boolean,'new operational surface is private by default');
savepoint injected;
grant all on public.gc_delivery_preferences,public.gc_iraq_shipments,public.gc_iraq_results,
  public.gc_iraq_members,public.gc_erbil_followup_v1,public.gc_erbil_portal_v1 to anon,authenticated,service_role;
grant execute on function public.gc_erbil_choice_v2(uuid,uuid,uuid,uuid,uuid,jsonb),
  public.gc_iraq_log_v1(uuid,text,int),public.gc_delivery_preferences_v1(uuid,uuid,jsonb),
  public.gc_erbil_attention_v1(uuid) to authenticated,anon;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_operations_access_ok'::boolean,'overbroad grants fail comparison before repair');
\set gc_applying_restore 1
\ir ../scripts/backup/restored-access.sql
\unset gc_applying_restore
select fixture.check_ok(:'gc_operations_access_ok'::boolean and :'gc_private_access_ok'::boolean,
  'restoring an Erbil backup removes unexpected dashboard, contact, shipment and proof access');
select fixture.check_ok(has_column_privilege('service_role','public.gc_delivery_preferences','addresses','update')
 and not has_column_privilege('service_role','public.gc_delivery_preferences','customer_id','update')
 and not has_column_privilege('service_role','public.gc_delivery_preferences','user_id','update')
 and has_column_privilege('service_role','public.gc_iraq_members','result_id','update')
 and not has_column_privilege('service_role','public.gc_iraq_members','item_id','update'),
 'restore allows only specific book updates and finalizing a manifest');
grant update(customer_id) on public.gc_delivery_preferences to service_role;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_operations_access_ok'::boolean,'even a single misplaced grant fails validation');
rollback to injected;
rollback;
