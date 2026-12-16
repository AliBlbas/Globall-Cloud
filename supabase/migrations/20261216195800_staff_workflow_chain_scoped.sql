-- Read-only workflow data. Keep browser roles off the underlying event table.
create or replace function private.staff_workflow_chain_scoped(p_lookup text, p_by_tracking boolean)
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  v_role text;
  v_branch text;
  v_finance boolean;
  v_key text := pg_catalog.btrim(p_lookup);
  v_id uuid;
  v_ship record;
  v_events jsonb;
begin
  if not private.is_real_authenticated_session() then
    raise exception 'staff access required' using errcode = '42501';
  end if;
  select s.role, nullif(pg_catalog.lower(pg_catalog.btrim(s.branch)), '') into v_role, v_branch
    from public.staff s where s.id = auth.uid() and s.is_active is true;
  if v_role is null or v_role not in
      ('super_admin','admin','accountant','finance','operations','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','driver','delivery') then
    raise exception 'staff access required' using errcode = '42501';
  end if;
  v_finance := v_role in ('super_admin','admin','accountant','finance');
  v_branch := case v_role when 'warehouse_china' then 'china' when 'warehouse_uae' then 'dubai'
                           when 'warehouse_erbil' then 'erbil' else v_branch end;
  -- Field roles require an explicit authorized branch; blank/all never widens access.
  if (not v_finance and (v_branch is null or v_branch = 'all'))
      or v_key is null or pg_catalog.length(v_key) not between 1 and 128 then return null; end if;
  if p_by_tracking is not true then
    if v_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null; end if;
    v_id := v_key::uuid;
  end if;
  begin
    select sh.id, sh.tracking_id, sh.route, sh.status into strict v_ship
      from public.shipments sh
      where (case when p_by_tracking is true then sh.tracking_id = v_key else sh.id = v_id end)
        and (v_finance or sh.branch = v_branch);
  exception when no_data_found or too_many_rows then return null;
  end;
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'event_type', e.event_type,
    'source_table', e.source_table, 'source_id', e.source_id,
    'payload', case when v_finance then e.payload else '{}'::jsonb end,
    'occurred_at', e.occurred_at) order by e.occurred_at, e.created_at, e.id), '[]'::jsonb)
    into v_events
    from public.staff_workflow_events e
    where e.shipment_id = v_ship.id::text and (
      v_finance or (e.event_type, e.source_table) in (
        ('shipment_created','shipments'),
        ('shipment_status','shipment_status_history'),
        ('shipment_status','shipment_events'),
        ('warehouse_movement','warehouse_movements'),
        ('staff_task','staff_tasks'),
        ('staff_task_update','staff_tasks')
      )
    );
  return jsonb_build_object('shipment', to_jsonb(v_ship), 'events', v_events);
end;
$$;
revoke all on function private.staff_workflow_chain_scoped(text,boolean) from public, anon, authenticated;
grant execute on function private.staff_workflow_chain_scoped(text,boolean) to authenticated;

create or replace function public.get_staff_workflow_chain_v2(p_lookup text, p_by_tracking boolean default false)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog
as $$
  select private.staff_workflow_chain_scoped(p_lookup, p_by_tracking);
$$;
revoke all on function public.get_staff_workflow_chain_v2(text,boolean) from public, anon, authenticated;
grant execute on function public.get_staff_workflow_chain_v2(text,boolean) to authenticated;
