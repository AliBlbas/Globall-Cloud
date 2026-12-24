-- An empty Supabase target may give the API roles
-- direct privileges by default. A source dump revoking only PUBLIC cannot remove them.
-- Change the new objects only inside the restore transaction, before any rows are copied.
\if :{?gc_applying_restore}
do $gc_restore_server$
begin
  if to_regclass('public.gc_loading_checks') is not null then
    revoke execute on function public.gc_loading_balance_v1(uuid),public.gc_loading_board_v1(uuid,uuid,text,int),
      public.gc_check_loading_v1(uuid,uuid,int,text,uuid),public.gc_check_loading_batch_v1(uuid,uuid,int,text[])
      from public,anon,authenticated;
    revoke all on public.gc_loading_checks,public.gc_loading_departures,public.gc_outbound_units,
      public.gc_loading_units,public.gc_loading_lines from public,anon,authenticated,service_role;
    grant select on public.gc_outbound_units,public.gc_loading_units,public.gc_loading_lines to service_role;
    grant select,insert on public.gc_loading_checks,public.gc_loading_departures to service_role;
    grant update(voided_at,reason,voided_by) on public.gc_loading_checks to service_role;
  end if;
  if to_regprocedure('public.gc_dispatch_with_reason_v1(uuid,uuid,int,text)') is not null then
    revoke execute on function public.gc_dispatch_with_reason_v1(uuid,uuid,int,text) from public,anon,authenticated;
  end if;
  if to_regclass('public.gc_iraq_shipments') is not null then
    revoke execute on function public.gc_erbil_staff_v1(uuid),
      public.gc_erbil_board_v2(uuid,text,text,text,int,int),
      public.gc_erbil_attention_v1(uuid)
      from public,anon,authenticated;
    revoke all on public.gc_iraq_shipments,public.gc_iraq_results,public.gc_iraq_members,
      public.gc_erbil_portal_v1,public.gc_erbil_followup_v1 from public,anon,authenticated,service_role;
    grant select,insert on public.gc_iraq_shipments,public.gc_iraq_results,public.gc_iraq_members to service_role;
    grant update(result_id) on public.gc_iraq_members to service_role;
    grant select on public.gc_erbil_portal_v1,public.gc_erbil_followup_v1 to service_role;
  end if;
  if to_regprocedure('public.gc_iraq_manifest_v1(uuid,uuid)') is not null then
    revoke execute on function public.gc_iraq_manifest_v1(uuid,uuid),
      public.gc_iraq_event_v1(uuid,uuid,uuid,uuid,text,text,text,text,text,uuid,text,boolean),
      public.gc_iraq_log_v1(uuid,text,int),
      public.gc_iraq_proof_v1(uuid,uuid,uuid)
      from public,anon,authenticated;
  end if;
  if to_regclass('public.gc_delivery_preferences') is not null then
    revoke execute on function public.gc_erbil_choice_v2(uuid,uuid,uuid,uuid,uuid,jsonb),
      public.gc_erbil_notice_v1(uuid,uuid),
      public.gc_delivery_preferences_v1(uuid,uuid,jsonb)
      from public,anon,authenticated;
    revoke all on public.gc_delivery_preferences from public,anon,authenticated,service_role;
    grant select,insert on public.gc_delivery_preferences to service_role;
    grant update(addresses,combine_notice,dismissed,version,updated_at) on public.gc_delivery_preferences to service_role;
  end if;
  if to_regclass('public.gc_erbil_requests') is not null then
    revoke execute on function public.gc_erbil_choice_v1(uuid,uuid,uuid,uuid,uuid,jsonb),
      public.gc_erbil_board_v1(uuid,text,text,text,int),
      public.gc_erbil_handover_v1(uuid[],uuid,text,text,jsonb,text,jsonb) from public,anon,authenticated;
    revoke all on public.gc_erbil_requests,public.gc_erbil_request_items,public.gc_erbil_current_v1,
      public.gc_erbil_batches_v1,public.gc_erbil_release_v1 from public,anon,authenticated,service_role;
    grant select,insert on public.gc_erbil_requests,public.gc_erbil_request_items to service_role;
    grant select on public.gc_erbil_current_v1,public.gc_erbil_batches_v1,public.gc_erbil_release_v1 to service_role;
  end if;
  if to_regclass('public.gc_receipt_targets_v1') is not null then
    revoke execute on function public.gc_receipt_manifest_v1(uuid,uuid,uuid,text,text,int),
      public.gc_scan_receipt_line_v1(uuid,uuid,uuid,text,text) from public,anon,authenticated;
    revoke all on public.gc_receipt_targets_v1 from public,anon,authenticated,service_role;
    grant select on public.gc_receipt_targets_v1 to service_role;
  end if;
  if to_regclass('public.gc_receipt_codes') is not null then
    revoke execute on function public.gc_customer_journey_v1(uuid,uuid,uuid,int),
      public.gc_receipt_request_v1(uuid,uuid,uuid,boolean),
      public.gc_receipt_deliver_v1(uuid,text,uuid,text,text,jsonb,uuid,uuid,uuid,int,jsonb)
      from public,anon,authenticated;
    revoke all on public.gc_receipt_codes from public,anon,authenticated,service_role;
    grant select,insert on public.gc_receipt_codes to service_role;
    grant update(attempts,digest,cancelled_at,verified_at,verified_by) on public.gc_receipt_codes to service_role;
  end if;
  if to_regclass('public.gc_cash_day_reviews') is not null then
    revoke execute on function public.gc_day_review_v1(uuid,date,uuid,text),public.gc_branch_month_v1(uuid,date)
      from public,anon,authenticated;
    revoke all on public.gc_cash_day_reviews,public.gc_debt_aging,public.gc_due_reminders,public.gc_cargo_margins
      from public,anon,authenticated,service_role;
    grant select,insert on public.gc_cash_day_reviews to service_role;
    grant select on public.gc_debt_aging,public.gc_due_reminders,public.gc_cargo_margins to service_role;
  end if;
end $gc_restore_server$;
\endif

-- Any part of a group requires every object in that group. An older backup with
-- none of the new groups still uses its original validation path.
with calls(area,signature) as (values
  ('regional','public.gc_erbil_staff_v1(uuid)'),
  ('regional','public.gc_erbil_board_v2(uuid,text,text,text,int,int)'),
  ('regional','public.gc_erbil_attention_v1(uuid)'),
  ('courier','public.gc_iraq_manifest_v1(uuid,uuid)'),
  ('courier','public.gc_iraq_event_v1(uuid,uuid,uuid,uuid,text,text,text,text,text,uuid,text,boolean)'),
  ('courier','public.gc_iraq_log_v1(uuid,text,int)'),
  ('courier','public.gc_iraq_proof_v1(uuid,uuid,uuid)'),
  ('book','public.gc_erbil_choice_v2(uuid,uuid,uuid,uuid,uuid,jsonb)'),
  ('book','public.gc_erbil_notice_v1(uuid,uuid)'),
  ('book','public.gc_delivery_preferences_v1(uuid,uuid,jsonb)'),
  ('onward','public.gc_erbil_choice_v1(uuid,uuid,uuid,uuid,uuid,jsonb)'),
  ('onward','public.gc_erbil_board_v1(uuid,text,text,text,int)'),
  ('onward','public.gc_erbil_handover_v1(uuid[],uuid,text,text,jsonb,text,jsonb)'),
  ('receiving','public.gc_receipt_manifest_v1(uuid,uuid,uuid,text,text,int)'),
  ('receiving','public.gc_scan_receipt_line_v1(uuid,uuid,uuid,text,text)'),
  ('loading','public.gc_loading_balance_v1(uuid)'),
  ('loading','public.gc_loading_board_v1(uuid,uuid,text,int)'),
  ('loading','public.gc_check_loading_v1(uuid,uuid,int,text,uuid)'),
  ('loading','public.gc_check_loading_batch_v1(uuid,uuid,int,text[])'),
  ('departure','public.gc_dispatch_with_reason_v1(uuid,uuid,int,text)'),
  ('handover','public.gc_customer_journey_v1(uuid,uuid,uuid,int)'),
  ('handover','public.gc_receipt_request_v1(uuid,uuid,uuid,boolean)'),
  ('handover','public.gc_receipt_deliver_v1(uuid,text,uuid,text,text,jsonb,uuid,uuid,uuid,int,jsonb)'),
  ('finance','public.gc_day_review_v1(uuid,date,uuid,text)'),
  ('finance','public.gc_branch_month_v1(uuid,date)')
), objects(area,relation,kind,edits) as (values
  ('regional','public.gc_iraq_shipments','r','{}'::text[]),
  ('regional','public.gc_iraq_members','r',array['result_id']),
  ('regional','public.gc_iraq_results','r','{}'::text[]),
  ('regional','public.gc_erbil_portal_v1','v','{}'::text[]),
  ('regional','public.gc_erbil_followup_v1','v','{}'::text[]),
  ('book','public.gc_delivery_preferences','r',array['addresses','combine_notice','dismissed','version','updated_at']),
  ('onward','public.gc_erbil_requests','r','{}'::text[]),
  ('onward','public.gc_erbil_request_items','r','{}'::text[]),
  ('onward','public.gc_erbil_current_v1','v','{}'::text[]),
  ('onward','public.gc_erbil_batches_v1','v','{}'::text[]),
  ('onward','public.gc_erbil_release_v1','v','{}'::text[]),
  ('receiving','public.gc_receipt_targets_v1','v','{}'::text[]),
  ('loading','public.gc_loading_checks','r',array['voided_at','reason','voided_by']),
  ('loading','public.gc_loading_departures','r','{}'::text[]),
  ('loading','public.gc_outbound_units','v','{}'::text[]),
  ('loading','public.gc_loading_units','v','{}'::text[]),
  ('loading','public.gc_loading_lines','v','{}'::text[]),
  ('handover','public.gc_receipt_codes','r',array['attempts','digest','cancelled_at','verified_at','verified_by']),
  ('finance','public.gc_cash_day_reviews','r','{}'::text[]),
  ('finance','public.gc_due_reminders','v','{}'::text[]),
  ('finance','public.gc_cargo_margins','v','{}'::text[]),
  ('finance','public.gc_debt_aging','v','{}'::text[])
), present(area) as (
  select area from calls where to_regprocedure(signature) is not null
  union select area from objects where relation<>'public.gc_debt_aging' and to_regclass(relation) is not null
)
select (
  not exists (
    select 1 from present join calls using(area)
    left join pg_proc f on f.oid=to_regprocedure(signature)
    where f.oid is null or f.prosecdef or has_function_privilege('anon',f.oid,'EXECUTE')
      or has_function_privilege('authenticated',f.oid,'EXECUTE')
      or not has_function_privilege('service_role',f.oid,'EXECUTE')
  ) and not exists (
    select 1 from present join objects using(area)
    left join pg_class c on c.oid=to_regclass(relation)
    where c.oid is null or c.relkind::text<>kind or (kind='r' and not c.relrowsecurity)
      or (kind='v' and not coalesce(c.reloptions @> array['security_invoker=true'],false))
      or exists (select 1 from (values ('anon'::name),('authenticated'::name)) a(who)
        where has_table_privilege(who,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          or has_any_column_privilege(who,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
      or not has_table_privilege('service_role',c.oid,'SELECT')
      or has_table_privilege('service_role',c.oid,'INSERT')<>(kind='r')
      or has_table_privilege('service_role',c.oid,'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or exists (select 1 from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
        and has_column_privilege('service_role',c.oid,a.attnum,'UPDATE')<>(a.attname::text=any(edits)))
  )
) as gc_operations_access_ok
\gset

-- Catalog metadata only. Do not query any users, factors, appointments or audit
-- events and do not call a restored function. Return just one boolean.
with api(role_name) as (
  values ('anon'::name), ('authenticated'::name), ('service_role'::name)
), work(history, enabled) as (
  -- Older backups predate the additional work register. When any part
  -- is present require the entire protected surface before loading data.
  select oid, oid is not null
    or to_regprocedure('public.gc_work_queue(jsonb)') is not null
    or to_regprocedure('private.gc_work_queue(jsonb)') is not null
  from (select to_regclass('private.gc_work_events') as oid) candidate
), protected(relation_id) as (
  values ('private.gc_organization_owner'::regclass), ('private.gc_access_history'::regclass)
  union all select history from work where enabled
), routines(function_id, allow_authenticated, definer) as (
  values
    ('private.gc_appoint_owner(uuid,text,text)'::regprocedure, false, false),
    ('private.gc_withdraw_owner(uuid,text)'::regprocedure, false, false),
    ('private.gc_owner_state()'::regprocedure, false, false),
    ('private.gc_owner_control(text,uuid,timestamptz,text)'::regprocedure, true, true),
    ('public.gc_owner_control(text,uuid,timestamptz,text)'::regprocedure, true, false)
  union all
  select to_regprocedure(signature), allow_authenticated, definer
  from work cross join (values
    ('private.gc_work_permitted(public.staff,text,text)', false, false),
    ('private.gc_work_assignable(text,text)', false, false),
    ('private.gc_work_code(text)', false, false),
    ('private.gc_work_recipients(uuid,uuid)', false, false),
    ('private.gc_work_sources(uuid,uuid,text)', false, false),
    ('private.gc_work_rows(public.staff,uuid,uuid,text)', false, false),
    ('private.gc_work_queue(jsonb)', true, true),
    ('public.gc_work_queue(jsonb)', true, false)
  ) x(signature,allow_authenticated,definer) where enabled
  union all
  select to_regprocedure(signature),true,definer
  from (values ('public.gc_owner_day_v1()',false),('private.gc_owner_day_v1()',true)) y(signature,definer)
    where to_regprocedure('public.gc_owner_day_v1()') is not null or to_regprocedure('private.gc_owner_day_v1()') is not null
)
select (
  :'gc_operations_access_ok'::boolean
  and not exists(select from api where has_function_privilege(role_name,to_regprocedure('dbdev.install(text,text,text)'),'EXECUTE'))
  and has_schema_privilege('authenticated','private','USAGE')
  and has_schema_privilege('authenticated','public','USAGE')
  and (select count(*)=(select count(*) from protected) and bool_and(c.relrowsecurity)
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
  and (select count(*)=(select count(*) from routines) and bool_and(p.prosecdef = r.definer)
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
