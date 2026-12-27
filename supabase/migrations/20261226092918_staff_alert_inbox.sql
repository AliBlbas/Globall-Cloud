-- The dashboard bell and the staff inbox use the same audience and unread state.
-- The Edge Function authenticates the caller. This function never accepts a role
-- or an array of readers from a browser and never sends a list of other readers.
create function public.gc_staff_alerts_v1(
  p_staff uuid, p_filter text default 'unread', p_before uuid default null, p_mark uuid default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  actor_role text;
  anchor timestamptz;
  result jsonb;
begin
  if p_filter is null or p_filter not in ('all','unread') or
      (p_mark is not null and (p_before is not null or p_filter <> 'unread')) then
    raise exception 'gc_invalid';
  end if;
  select role into actor_role from public.staff
    where id=p_staff and active and is_active
      and role in ('super_admin','admin','accountant','finance','operations','warehouse',
        'warehouse_china','warehouse_uae','warehouse_erbil','delivery');
  if not found then raise exception 'gc_forbidden'; end if;
  if p_mark is not null then
    -- Preserve membership and audience until the acknowledgement commits.
    perform 1 from public.staff where id=p_staff and role=actor_role and active and is_active for share;
    if not found then raise exception 'gc_forbidden'; end if;
    -- Updating the array on the server preserves other staff's concurrent reads.
    update public.staff_alerts a
    set read_by = case when coalesce(p_staff=any(a.read_by),false) then a.read_by
      else array_append(coalesce(a.read_by,'{}'::uuid[]),p_staff) end
    where a.id=p_mark and (nullif(a.audience_role,'') is null or a.audience_role=actor_role);
    if not found then raise exception 'gc_alert_changed'; end if;
    return jsonb_build_object('ok',true,'id',p_mark);
  end if;
  if p_before is not null then
    select created_at into anchor from public.staff_alerts
    where id=p_before and (nullif(audience_role,'') is null or audience_role=actor_role);
    if not found or anchor is null then raise exception 'gc_alert_changed'; end if;
  end if;
  with allowed as materialized (
    select id,created_at, not coalesce(p_staff=any(read_by),false) as unread
    from public.staff_alerts where nullif(audience_role,'') is null or audience_role=actor_role
  ), batch as materialized (
    select * from allowed
    where (p_filter='all' or unread) and (anchor is null or (created_at,id)<(anchor,p_before))
    order by created_at desc,id desc limit 9
  ), page as (
    select a.id,a.title,a.body,a.severity,a.created_at,b.unread
    from batch b join public.staff_alerts a on a.id=b.id
    order by a.created_at desc,a.id desc limit 8
  )
  select jsonb_build_object('total',count(*),'unread',count(*) filter(where unread),
    'filter',p_filter,'before',p_before,'more',(select count(*)>8 from batch),
    'items',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id desc) from page p),'[]'::jsonb))
    into result from allowed;
  return result;
end;
$$;
revoke all on function public.gc_staff_alerts_v1(uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.gc_staff_alerts_v1(uuid,text,uuid,uuid) to service_role;
