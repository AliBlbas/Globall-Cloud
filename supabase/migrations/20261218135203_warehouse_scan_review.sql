-- A scan and the corresponding staff decision must commit together. Keep
-- cargo_receive_line_v2 for callers without a barcode and older installations.
create or replace function public.cargo_receive_reviewed_v1(
  p_load_id uuid, p_customer_id uuid, p_gc_code text, p_label text, p_item_type text,
  p_boxes integer, p_pieces integer, p_dubai_weight_kg numeric, p_cbm numeric,
  p_received_on date, p_photos jsonb, p_rate_usd_per_kg numeric, p_actor uuid,
  p_tracking text, p_carrier text, p_read_method text, p_review jsonb,
  p_prealert_id uuid, p_confirmed boolean, p_session uuid default null
) returns setof public.cargo_load_items
language plpgsql security invoker set search_path = ''
as $$
declare
  v_row public.cargo_load_items;
  v_staff text;
  v_pre uuid;
  v_owner uuid;
  v_code text;
  v_override boolean;
begin
  select s.full_name into v_staff from public.staff s where s.id=p_actor and s.is_active;
  if not found then raise exception 'cargo_invalid_staff'; end if;
  if p_tracking is null or p_review is null or jsonb_typeof(p_review) <> 'object'
     or length(p_review::text)>900 or (p_review->>'reason') is null
     or (p_review->>'reason') not in ('match','other','missing','multiple','uncertain','manual','unverified','unknown') then
    raise exception 'cargo_invalid_review';
  end if;

  -- A previous confirmation cannot be reused for a changed pre-alert.
  select a.id, a.directory_customer_id, d.gc_code into v_pre,v_owner,v_code
  from public.cargo_prealerts a
  left join public.customer_directory d on d.id=a.directory_customer_id
  where a.tracking_number=p_tracking and a.status='waiting' for update of a;
  v_override := v_pre is not null and v_owner is distinct from p_customer_id;
  if v_pre is distinct from p_prealert_id or (v_override and p_confirmed is not true) then
    raise exception 'cargo_prealert_changed';
  end if;

  select * into strict v_row from public.cargo_receive_line_v2(
    p_load_id,p_customer_id,p_gc_code,p_label,p_item_type,p_boxes,p_pieces,p_dubai_weight_kg,p_cbm,
    p_received_on,p_photos,p_rate_usd_per_kg,p_actor,p_tracking,p_carrier,p_read_method,p_session);
  if v_override or p_review->>'reason'<>'match' or p_review->>'selected' is distinct from p_gc_code then
    insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values (p_actor,v_staff,'cargo.scan_review',v_row.id::text,
      (p_review || jsonb_build_object('tracking',p_tracking,'load_id',p_load_id,'session',p_session,
        'assigned',p_gc_code,'registered',v_code,'overrode_registration',v_override,'method',p_read_method))::text);
  end if;
  return next v_row;
end;
$$;
revoke all on function public.cargo_receive_reviewed_v1(uuid,uuid,text,text,text,integer,integer,numeric,numeric,date,jsonb,numeric,uuid,text,text,text,jsonb,uuid,boolean,uuid) from public,anon,authenticated;
grant execute on function public.cargo_receive_reviewed_v1(uuid,uuid,text,text,text,integer,integer,numeric,numeric,date,jsonb,numeric,uuid,text,text,text,jsonb,uuid,boolean,uuid) to service_role;
