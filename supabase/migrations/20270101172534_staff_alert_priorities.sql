-- Staff bell and inbox share one audience, count and snapshot. Keep v1 intact
-- for earlier clients. A staff alert and a personal notification can share a UUID.
create function public.gc_staff_alerts_v2(
  p_staff uuid, p_filter text default 'unread', p_before uuid default null,
  p_source text default null, p_mark uuid default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  actor_role text;
  result jsonb;
begin
  if p_filter is null or p_filter not in ('summary','unread','priority','personal','all')
    or (p_before is not null and p_filter='summary')
    or (p_mark is not null and (p_before is not null or p_filter<>'unread'))
    or ((p_source is null) <> (p_before is null and p_mark is null))
    or p_source not in ('staff','personal') then
    raise exception 'gc_invalid';
  end if;

  select role into actor_role from public.staff where id=p_staff and active and is_active
    and role in ('super_admin','admin','accountant','finance','operations','warehouse',
      'warehouse_china','warehouse_uae','warehouse_erbil','delivery');
  -- Same personal audience as account-admin. An old assignment is not permission.
  if not found or (actor_role='finance' and (p_filter='personal' or p_source='personal')) then
    raise exception 'gc_forbidden';
  end if;

  if p_mark is not null then
    perform 1 from public.staff where id=p_staff and role=actor_role and active and is_active for share;
    if not found then raise exception 'gc_forbidden'; end if;
    if p_source='staff' then
      perform public.gc_staff_alerts_v1(p_staff,'unread',null,p_mark);
    else
      update public.staff_notifications set read_at=coalesce(read_at,statement_timestamp())
        where id=p_mark and staff_id=p_staff;
      if not found then raise exception 'gc_alert_changed'; end if;
    end if;
    return jsonb_build_object('ok',true,'id',p_mark,'source',p_source,'staff_id',p_staff);
  end if;

  -- Cursor keys are immutable across acknowledgements. Read status only filters
  -- the page, so marking the previous page's last item cannot lose its successor.
  with allowed as materialized (
    select 'staff'::text as source, a.id,a.created_at,
      coalesce(lower(btrim(a.severity)) in ('high','urgent','critical'),false) as priority,
      not coalesce(p_staff=any(a.read_by),false) as unread
    from public.staff_alerts a where nullif(a.audience_role,'') is null or a.audience_role=actor_role
    union all
    select 'personal',n.id,n.created_at,false,n.read_at is null
    from public.staff_notifications n where n.staff_id=p_staff and actor_role<>'finance'
  ), scoped as (
    select *, (p_filter='unread' and priority) as promoted
    from allowed where p_filter<>'summary'
      and (p_filter<>'personal' or source='personal') and (p_filter<>'priority' or priority)
  ), anchor as (
    select promoted,created_at,source,id from scoped where id=p_before and source=p_source
  ), batch as materialized (
    select * from scoped where (p_filter in ('personal','all') or unread)
      and (p_before is null or (promoted,created_at,source,id)<(select * from anchor))
    order by promoted desc,created_at desc,source desc,id desc limit 9
  ), page as (
    select b.id,b.source,b.created_at,b.priority,b.unread,
      coalesce(a.title,n.title) as title,coalesce(a.body,n.body) as body,
      case when n.entity_type='quote_request' then n.entity_type end as entity_type,
      case when n.entity_type='quote_request' then n.entity_id end as entity_id
    from batch b
    left join public.staff_alerts a on b.source='staff' and a.id=b.id
    left join public.staff_notifications n on b.source='personal' and n.id=b.id and n.staff_id=p_staff
    order by b.promoted desc,b.created_at desc,b.source desc,b.id desc limit 8
  )
  select jsonb_build_object(
    'version',2,'staff_id',p_staff,'filter',p_filter,'before',p_before,'before_source',p_source,
    'total',count(*),'unread',count(*) filter(where unread),
    'priority',count(*) filter(where priority and unread),
    'personal',count(*) filter(where source='personal'),
    'personal_unread',count(*) filter(where source='personal' and unread),
    'latest',max(created_at),'more',(select count(*)>8 from batch),
    'items',coalesce((select jsonb_agg(to_jsonb(p) order by (p_filter='unread' and p.priority) desc,
        p.created_at desc,p.source desc,p.id desc) from page p),'[]'::jsonb))
    into result from allowed
    having (p_before is null or exists(select 1 from anchor))
      and exists(select 1 from public.staff where id=p_staff and active and is_active and role=actor_role);
  if result is null then raise exception 'gc_alert_changed'; end if;
  return result;
end;
$$;
revoke all on function public.gc_staff_alerts_v2(uuid,text,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.gc_staff_alerts_v2(uuid,text,uuid,text,uuid) to service_role;
