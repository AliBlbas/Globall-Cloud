-- Aggregate on the server so REST row caps cannot silently undercount work.
-- The Edge handler supplies the authenticated staff ID. Clients have no RPC grant.
create or replace function public.gc_operational_counts(p_actor uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare
  who public.staff%rowtype;
  quality jsonb;
  workflow jsonb;
  held bigint;
  branch_key text;
  review boolean;
  manage boolean;
begin
  select * into who from public.staff where id=p_actor and is_active;
  if not found or who.role is null or who.role not in
    ('super_admin','admin','accountant','finance','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','delivery','driver')
    then raise exception 'gc_forbidden'; end if;
  manage := who.role in ('super_admin','admin');
  review := manage or who.role in ('accountant','finance');
  branch_key := case when manage then 'all' when who.role='warehouse_china' then 'china'
    when who.role='warehouse_uae' then 'dubai' when who.role='warehouse_erbil' then 'hawler'
    else lower(coalesce(nullif(trim(who.branch),''),'unassigned')) end;
  with scoped as (
    select s.id,s.customer_gc_code,s.transport_mode,s.operational_status,s.status,s.tracking_updated_at,s.created_at
    from public.shipments s where s.archived_at is null
      and lower(coalesce(s.status::text,'')) not in ('delivered','completed','cancelled','canceled','void','returned')
      and (branch_key='all' or lower(s.branch)=branch_key or
        (branch_key in ('erbil','hawler') and lower(s.branch) in ('erbil','hawler')) or
        (branch_key in ('uae','dubai') and lower(s.branch) in ('uae','dubai')))
      and (who.role not in ('delivery','driver') or s.assigned_staff_id=p_actor)
  )
  select jsonb_build_object(
    'shipments',count(*),
    'missing_gc',count(*) filter(where nullif(trim(s.customer_gc_code),'') is null),
    'missing_mode',count(*) filter(where nullif(trim(s.transport_mode::text),'') is null),
    'missing_operational_status',count(*) filter(where nullif(trim(s.operational_status::text),'') is null),
    'missing_timeline',count(*) filter(where not exists(
      select 1 from public.shipment_tracking_events e where e.shipment_id=s.id::text)),
    'stale_72h',count(*) filter(where coalesce(s.tracking_updated_at,s.created_at,'-infinity') < now()-interval '72 hours'),
    'warehouse_receipts',case when manage then (select count(*) from public.warehouse_receipts) end,
    'finance_transactions',case when review then (select count(*) from public.finance_transactions) end,
    'alerts',case when manage then (select count(*) from public.staff_alerts) end,
    'tasks_open',(select count(*) from public.staff_tasks t where t.status not in ('done','cancelled')
      and (manage or t.assignee_id=p_actor))
  ),count(*) filter(where lower(coalesce(nullif(trim(s.operational_status::text),''),s.status::text,'')) in ('hold','on_hold'))
    into quality,held from scoped s;
  select jsonb_build_object(
    'excel_review_pending',case when review then (select count(*)
      from public.excel_import_rows r join public.excel_import_batches b on b.id=r.batch_id
      where b.import_status in ('prepared','uploaded','reviewing')
        and r.review_status in ('unreviewed','needs_mapping')) else 0 end,
    'notifications_failed',count(*),
    'notifications_failed_by_channel',jsonb_build_object('email',count(*) filter(where channel='email'),
      'whatsapp',count(*) filter(where channel='whatsapp'),'sms',count(*) filter(where channel='sms')),
    'shipments_on_hold',held,'can_review',review,'can_monitor',manage
  ) into workflow from public.notification_outbox where manage and status='failed';
  return jsonb_build_object('quality',quality,'workflow',workflow);
end $$;
revoke all on function public.gc_operational_counts(uuid) from public,anon,authenticated;
grant execute on function public.gc_operational_counts(uuid) to service_role;

-- Auth owns the factor records. Return only whether each active staff member
-- has a verified factor. No contact info, factor IDs, keys or tokens.
create or replace function public.gc_staff_assurance(p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_rows jsonb;
begin
  if not exists(select 1 from public.staff where id=p_actor and is_active and role='super_admin')
    then raise exception 'gc_forbidden'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'name',s.full_name,'role',s.role,'branch',s.branch,'self',s.id=p_actor,
    'protected',exists(select 1 from auth.mfa_factors f where f.user_id=s.id and f.status='verified'),
    'last_login',(select u.last_sign_in_at from auth.users u where u.id=s.id),
    'grants',(select count(*) from public.staff_permission_grants g where g.staff_id=s.id),
    'permissions',(select count(*) from public.staff_permissions p where p.staff_id=s.id)
  ) order by (s.id=p_actor) desc,s.role,s.full_name,s.id),'[]') into v_rows from public.staff s where s.is_active;
  return jsonb_build_object('staff',v_rows,
    'inactive_grants',(select count(*) from public.staff_permission_grants g join public.staff s on s.id=g.staff_id where not s.is_active),
    'worker',(select checked_at from public.gc_wa_health where singleton),
    'failed_notifications',(select count(*) from public.notification_outbox where status='failed'),
    'stalled_notifications',(select count(*) from public.notification_outbox
      where status='processing' and updated_at<now()-interval '15 minutes'),
    'stalled_payments',(select count(*) from public.payment_sessions
      where status in ('created','pending') and created_at<now()-interval '1 day'),
    'checked_at',now());
end $$;
revoke all on function public.gc_staff_assurance(uuid) from public,anon,authenticated;
grant execute on function public.gc_staff_assurance(uuid) to service_role;
