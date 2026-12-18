-- Isolated copy of the active shipment trigger. The original 2026-08
-- function predated the UUID shipment migration. No data or credentials.
create table public.delivery_assignments (
  id uuid primary key default gen_random_uuid(),
  shipment_id text not null,
  assigned_staff_id uuid,
  status text,
  pickup_at timestamp with time zone,
  delivered_at timestamp with time zone,
  proof_id uuid,
  note text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  checked_in_at timestamp with time zone,
  check_in_lat numeric,
  check_in_lng numeric,
  check_out_at timestamp with time zone,
  check_out_lat numeric,
  check_out_lng numeric,
  route_started_at timestamp with time zone,
  last_driver_lat numeric,
  last_driver_lng numeric,
  last_driver_location_at timestamp with time zone,
  route_note text
);
create table public.delivery_proofs (
  id uuid primary key default gen_random_uuid(),
  shipment_id text not null unique,
  delivered_at timestamp with time zone,
  receiver_name text,
  receiver_phone text,
  signature_url text,
  photo_urls jsonb default '[]',
  note text,
  latitude numeric,
  longitude numeric,
  created_by uuid,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
alter table public.shipment_tracking_events add column status_key text, add column title text, add column note text, add column location_label text,
  add column lat numeric, add column lng numeric, add column occurred_at timestamptz, add column photos jsonb,
  add column created_by uuid, add column is_public boolean;
CREATE OR REPLACE FUNCTION public.handle_delivery_proof_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  shipment_row public.shipments%rowtype;
  assignment_id uuid;
  notification_exists boolean;
  v_shipment_uuid uuid;
  v_delivery_at timestamptz := coalesce(new.delivered_at, now());
begin
  begin
    v_shipment_uuid := trim(new.shipment_id)::uuid;
  exception when invalid_text_representation then
    return new;
  end;

  select * into shipment_row
  from public.shipments
  where id=v_shipment_uuid
  for update;
  if not found then return new; end if;

  select da.id into assignment_id
  from public.delivery_assignments da
  where da.shipment_id=new.shipment_id
    and da.status not in ('delivered','cancelled')
  order by da.created_at desc
  limit 1;

  if assignment_id is not null then
    update public.delivery_assignments
    set status='delivered', delivered_at=v_delivery_at, proof_id=new.id,
        note=coalesce(new.note,note), updated_at=now()
    where id=assignment_id;
  end if;

  update public.shipments
  set operational_status='delivered',
      current_step_index=greatest(coalesce(current_step_index,0),5),
      status=case when current_step_index is null or current_step_index<5 then 'delivered' else status end,
      tracking_updated_at=now(),
      step_dates=jsonb_set(coalesce(step_dates,'{}'::jsonb),'{delivered}',to_jsonb(v_delivery_at),true)
  where id=v_shipment_uuid;

  insert into public.shipment_tracking_events(shipment_id,status_key,title,note,location_label,lat,lng,occurred_at,photos,created_by,created_at,is_public)
  select new.shipment_id,'delivered','Shipment delivered',coalesce(new.note,'Delivery proof recorded.'),null,new.latitude,new.longitude,v_delivery_at,coalesce(new.photo_urls,'[]'::jsonb),new.created_by,now(),true
  where not exists (
    select 1 from public.shipment_tracking_events ste
    where ste.shipment_id=new.shipment_id and ste.status_key='delivered'
      and ste.occurred_at between v_delivery_at-interval '5 minutes' and v_delivery_at+interval '5 minutes'
  );

  if shipment_row.customer_user_id is not null then
    select exists(
      select 1 from public.customer_notifications cn
      where cn.customer_user_id=shipment_row.customer_user_id
        and cn.shipment_id=new.shipment_id
        and cn.kind='delivery_completed'
        and cn.created_at>=now()-interval '24 hours'
    ) into notification_exists;
    if not notification_exists then
      insert into public.customer_notifications(customer_user_id,shipment_id,kind,title,body,action_url)
      values(shipment_row.customer_user_id,new.shipment_id,'delivery_completed','Shipment delivered','Your shipment has been delivered successfully.','/?track='||new.shipment_id);
    end if;
  end if;
  return new;
end;
$function$;
create trigger delivery_proofs_completion_automation_trg after insert on public.delivery_proofs
  for each row execute function public.handle_delivery_proof_completion();
