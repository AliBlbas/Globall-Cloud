-- A load that the origin could not register is entered in Erbil, with its goods, by a super admin or an admin.
-- It is stored as arrived: no receiving, loading scan or departure in the origin is made up for it.
alter table public.cargo_loads
  add column registered_in_erbil boolean not null default false,
  add column goods_dates date[] not null default '{}',
  add column declared_cartons integer,
  add column declared_weight_kg numeric(10,2),
  add column declared_cbm numeric(10,3),
  add constraint cargo_loads_goods_dates_check check (cardinality(goods_dates)<=62 and array_position(goods_dates,null) is null),
  add constraint cargo_loads_declared_check check (declared_cartons between 1 and 99999 and declared_weight_kg>0 and declared_cbm>0);
alter table public.cargo_load_items add column registered_in_erbil boolean not null default false;
comment on column public.cargo_loads.goods_dates is 'The days the goods are from, for a load registered in Erbil.';
comment on column public.cargo_loads.declared_cartons is 'What the load should hold in all, as told to Erbil; the lines are counted separately.';
comment on column public.cargo_load_items.registered_in_erbil is 'Entered in Erbil: never part of a count or departure of the origin.';

-- One customer's goods of one type, all in one step: the line, one received sticker per carton, the weight and price.
-- The same customer and type already on the load is returned as "exists"; staff then add to it on purpose (p_add_to).
create function public.cargo_erbil_register_line_v1(p_load uuid,p_actor uuid,p_line jsonb,p_codes text[],p_add_to uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  trip public.cargo_loads; line public.cargo_load_items; draft public.cargo_load_items;
  owner_key text; qty numeric; measured boolean; away boolean; arrived timestamptz;
begin
  if not exists(select 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin'))
    then raise exception 'gc_forbidden'; end if;
  -- The same parent lock as receiving, scanning, weighing and departure.
  select * into trip from public.cargo_loads where id=p_load for update;
  if not found then raise exception 'cargo_load_not_found' using errcode='P0002'; end if;
  -- The codes belong to one save, so a second attempt after a lost answer finds the first.
  select i.* into line from public.cargo_parcels p join public.cargo_load_items i on i.id=p.item_id
    where p.tracking_number=p_codes[1] and p.load_id=p_load and p.created_by=p_actor;
  if found then return jsonb_build_object('item',to_jsonb(line),'repeated',true); end if;
  if trip.status='closed' then raise exception 'cargo_load_closed'; end if;
  if trip.status<>'arrived' then raise exception 'cargo_load_not_arrived'; end if;

  draft:=jsonb_populate_record(null::public.cargo_load_items,p_line);
  if (draft.boxes+draft.pieces>0 and cardinality(p_codes)=greatest(draft.boxes,1) and cardinality(p_codes)<=999
      and coalesce(draft.weight_kg,1)>0 and coalesce(draft.cbm,1)>0) is not true then raise exception 'cargo_register_invalid'; end if;
  draft.dubai_received_dates:=coalesce((select array_agg(distinct d order by d) from unnest(draft.dubai_received_dates) d),'{}');
  owner_key:=coalesce(draft.directory_customer_id::text,upper(btrim(draft.customer_label)));
  qty:=case when trip.billing_unit='cbm' then draft.cbm else draft.weight_kg end;
  arrived:=coalesce(trip.arrived_at,now());

  select * into line from public.cargo_load_items
    where load_id=p_load and customer_key=owner_key and item_type=draft.item_type for update;
  if found then
    measured:=line.erbil_arrived_at is not null and case when line.billing_unit='cbm' then line.cbm else line.weight_kg end is not null;
    away:=exists(select 1 from public.gc_iraq_members where item_id=line.id and result_id is null)
      or exists(select 1 from public.gc_trip_stops where item_id=line.id and status in ('assigned','out','delayed'));
    if p_add_to is null then
      return jsonb_build_object('exists',to_jsonb(line),'measured',measured,
        'locked',case when line.delivered_at is not null then 'delivered' when away then 'out' end);
    end if;
  end if;
  -- private.gc_recheck_loading() reads this: goods registered here were never in the count of the origin.
  perform set_config('gc.erbil_register',p_load::text,true);
  if p_add_to is null then
    insert into public.cargo_load_items(load_id,directory_customer_id,gc_code,customer_label,item_type,billing_unit,boxes,pieces,
        weight_kg,cbm,rate_usd_per_kg,dubai_received_dates,erbil_photos,erbil_arrived_at,registered_in_erbil,created_by,updated_by)
      values(p_load,draft.directory_customer_id,draft.gc_code,btrim(draft.customer_label),draft.item_type,trip.billing_unit,draft.boxes,draft.pieces,
        draft.weight_kg,draft.cbm,draft.rate_usd_per_kg,draft.dubai_received_dates,coalesce(draft.erbil_photos,'[]'),
        case when qty is not null then arrived end,true,p_actor,p_actor)
      returning * into line;
  else
    if line.id is distinct from p_add_to then raise exception 'cargo_register_changed'; end if;
    if line.delivered_at is not null then raise exception 'cargo_already_delivered'; end if;
    if away then raise exception 'cargo_goods_out'; end if;
    -- A line is weighed as a whole: an addition has a weight exactly when the rest has one.
    if measured is distinct from (qty is not null) then raise exception 'cargo_register_weight'; end if;
    update public.cargo_load_items set boxes=boxes+draft.boxes,pieces=pieces+draft.pieces,
        weight_kg=coalesce(weight_kg+draft.weight_kg,weight_kg),cbm=coalesce(cbm+draft.cbm,cbm),
        rate_usd_per_kg=coalesce(rate_usd_per_kg,draft.rate_usd_per_kg),
        dubai_received_dates=array(select distinct d from unnest(dubai_received_dates||draft.dubai_received_dates) d order by d),
        erbil_photos=erbil_photos||coalesce(draft.erbil_photos,'[]'),updated_by=p_actor
      where id=line.id returning * into line;
  end if;
  insert into public.cargo_parcels(tracking_number,carrier,kind,carton_no,carton_total,load_id,item_id,directory_customer_id,gc_code,
      received_on,read_method,created_by,erbil_scanned_at,erbil_scanned_by)
    select c.code,'GLOBALL CLOUD','sticker',c.n,cardinality(p_codes),p_load,line.id,line.directory_customer_id,line.gc_code,
      coalesce(draft.dubai_received_dates[cardinality(draft.dubai_received_dates)],(arrived at time zone 'Asia/Baghdad')::date),
      'manual',p_actor,arrived,p_actor
    from unnest(p_codes) with ordinality as c(code,n);
  perform set_config('gc.erbil_register','',true);
  return jsonb_build_object('item',to_jsonb(line));
end $$;

-- Deleting a load also deletes its lines, so only an empty one, registered here by mistake, may go.
create function public.cargo_erbil_delete_load_v1(p_load uuid,p_actor uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare registered boolean;
begin
  if not exists(select 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin'))
    then raise exception 'gc_forbidden'; end if;
  select registered_in_erbil into registered from public.cargo_loads where id=p_load for update;
  if not found then raise exception 'cargo_load_not_found' using errcode='P0002'; end if;
  if not registered then raise exception 'gc_forbidden'; end if;
  if exists(select 1 from public.cargo_load_items where load_id=p_load) or exists(select 1 from public.cargo_payments where load_id=p_load)
    then raise exception 'cargo_load_not_empty'; end if;
  delete from public.cargo_loads where id=p_load;
exception when foreign_key_violation then
  raise exception 'cargo_load_not_empty'; -- costs, requests or transit notes point to it
end $$;
-- The arrival day of the load is also the day its goods were received; correcting one corrects the other.
create function private.gc_erbil_arrival_corrected() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  update public.cargo_parcels p set erbil_scanned_at=new.arrived_at,
      received_on=case when cardinality(i.dubai_received_dates)=0 then (new.arrived_at at time zone 'Asia/Baghdad')::date else p.received_on end
    from public.cargo_load_items i
    where i.id=p.item_id and p.load_id=new.id and i.registered_in_erbil and p.erbil_scanned_at=old.arrived_at;
  update public.cargo_load_items set erbil_arrived_at=new.arrived_at
    where load_id=new.id and registered_in_erbil and erbil_arrived_at=old.arrived_at;
  return null;
end $$;
create trigger gc_erbil_arrival_corrected after update of arrived_at on public.cargo_loads for each row
  when (new.registered_in_erbil and new.arrived_at is not null and new.arrived_at is distinct from old.arrived_at)
  execute function private.gc_erbil_arrival_corrected();
revoke all on function public.cargo_erbil_register_line_v1(uuid,uuid,jsonb,text[],uuid),public.cargo_erbil_delete_load_v1(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.cargo_erbil_register_line_v1(uuid,uuid,jsonb,text[],uuid),public.cargo_erbil_delete_load_v1(uuid,uuid)
  to service_role;

-- The owner's report counts what each depot took in and sent. Goods entered in Erbil, and a sticker made after its carton
-- arrived, are no movement of the origin. Only these two lines change; if they are not there, nothing is applied.
do $$
declare
  report text:=pg_get_functiondef('public.gc_management_report(uuid,text,date)'::regprocedure);
  own constant text:='(i.registered_in_erbil or p.erbil_scanned_at<=p.created_at) is not true';
  taken constant text:='coalesce(p.received_on,(p.created_at at time zone ''Asia/Baghdad'')::date) as received';
  sent constant text:='case when l.status in (''shipped'',''arrived'',''closed'') then l.shipped_at end as shipped';
begin
  if cardinality(string_to_array(report,taken))<>2 or cardinality(string_to_array(report,sent))<>2
    then raise exception 'gc_management_report is not the version this was written for'; end if;
  execute replace(replace(report,taken,'case when '||own||' then '||replace(taken,' as received',' end as received')),
    sent,replace(sent,'case when ','case when '||own||' and '));
end $$;

-- As before, plus one exception: goods registered in Erbil may change on a load whose departure was fully checked.
create or replace function private.gc_recheck_loading() returns trigger language plpgsql security invoker set search_path='' as $$
declare lid uuid; dest text; current_status text; current_pass integer; old_unit uuid; origin_goods boolean;
begin
 if tg_table_name='gc_stock_events' then
   if new.kind not in ('hold','damage') or new.depot='hawler' then return new; end if;
   select load_id into lid from public.gc_outbound_units where unit_id=new.parcel_id;
   if lid is null then raise exception 'gc_not_in_stock'; end if;
   select origin,status into dest,current_status from public.cargo_loads where id=lid for share;
   if current_status<>'receiving' or dest<>new.depot then raise exception 'gc_not_in_stock'; end if;
   update public.gc_loading_checks set voided_at=clock_timestamp(),reason='hold',voided_by=new.actor
    where unit_id=new.parcel_id and voided_at is null;
   return new;
 end if;
 -- PostgREST may send unchanged counts with a rate/weight correction.
 if tg_op='UPDATE' then
   if new.load_id is distinct from old.load_id then raise exception 'gc_loading_changed'; end if;
   if tg_table_name='cargo_load_items' then
     if (old.boxes,old.pieces,old.directory_customer_id,old.gc_code,old.customer_label,old.item_type)
       is not distinct from (new.boxes,new.pieces,new.directory_customer_id,new.gc_code,new.customer_label,new.item_type)
       then return new; end if;
   else
     if (old.tracking_number,old.item_id,old.directory_customer_id,old.gc_code,old.kind,old.packed_carton_id)
       is not distinct from (new.tracking_number,new.item_id,new.directory_customer_id,new.gc_code,new.kind,new.packed_carton_id)
       then return new; end if;
   end if;
 end if;
 lid:=case when tg_op='INSERT' then new.load_id else old.load_id end;
 select origin,status,loading_pass into dest,current_status,current_pass from public.cargo_loads where id=lid for share;
 if dest not in ('dubai','china') or dest is null then
   if tg_op='DELETE' then return old; end if;
   return new;
 end if;
 if current_status<>'receiving' then
   if tg_table_name='cargo_load_items' then
     origin_goods:=not case tg_op when 'INSERT' then new.registered_in_erbil when 'DELETE' then old.registered_in_erbil
       else old.registered_in_erbil and new.registered_in_erbil end;
   else
     -- A line that is gone was already judged by its own delete.
     origin_goods:=exists(select 1 from public.cargo_load_items where id in (old.item_id,new.item_id) and not registered_in_erbil);
   end if;
   -- Keep historical loads, and loads sent with a reason, editable: their counts were not verified.
   if origin_goods and coalesce(current_setting('gc.erbil_register',true),'')<>lid::text
     and exists(select 1 from public.gc_loading_checks h where h.load_id=lid and h.pass=current_pass and h.voided_at is null)
     and not exists(select 1 from public.gc_loading_departures d where d.load_id=lid and d.pass=current_pass and d.reason is not null) then
      raise exception 'gc_loading_changed';
   end if;
 elsif tg_op<>'INSERT' then
   if tg_table_name='cargo_load_items' then
     if tg_op='DELETE' or (old.directory_customer_id,old.gc_code,old.customer_label,old.item_type)
           is distinct from (new.directory_customer_id,new.gc_code,new.customer_label,new.item_type) then
       update public.gc_loading_checks set voided_at=clock_timestamp(),reason='changed'
        where item_id=old.id and voided_at is null;
     end if;
   else
     old_unit:=coalesce(old.packed_carton_id,old.id);
     update public.gc_loading_checks set voided_at=clock_timestamp(),
        reason=case when tg_op='DELETE' then 'changed' else 'repacked' end
       where unit_id=old_unit and voided_at is null;
   end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
