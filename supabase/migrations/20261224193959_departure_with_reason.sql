-- A manager can send an unfinished load by writing the reason. Every other
-- departure still needs each unit scanned. The exception keeps the real counts.
alter table public.gc_loading_departures
 add column reason text, add column expected int, add column held int, add column problems int,
 drop constraint gc_loading_departures_units_check,
 add constraint gc_departure_counts check (case when reason is null
   then units>0 and expected is null and held is null and problems is null
   else units>=0 and char_length(reason) between 5 and 500 and expected>=0 and held>=0 and problems>=0
     and expected is not null and held is not null and problems is not null end);

-- Each parcel is received as one box or as one piece, so a line can hold both.
-- Its labels are extra only when they do not match that total.
create or replace view public.gc_loading_lines with (security_invoker=true) as
 select i.load_id,i.id as item_id,i.gc_code,i.item_type,i.customer_label,
   (i.expected-i.shared) as expected,(i.registered-i.shared) as registered,i.boxes,
   greatest(0,i.expected-i.registered) as unlabelled,
   case when i.erbil_arrived_at is not null or i.delivered_at is not null then 'moved'
        when i.expected=0 then 'unknown'
        when i.expected>i.registered then 'unlabelled'
        when i.packed_parcels=0 and i.boxes>0 and i.registered>i.boxes
          and i.registered<>i.boxes+coalesce(i.pieces,0) then 'extra'
   end as issue
 from public.gc_erbil_receipt_lines i;

create or replace function private.gc_loading_gate() returns trigger language plpgsql security invoker set search_path='' as $$
declare balance jsonb; sent timestamptz;
begin
 if new.loading_pass is distinct from old.loading_pass then raise exception 'gc_loading_changed'; end if;
 if old.origin not in ('dubai','china') then return new; end if;
 if old.status='receiving' and new.status<>'receiving' then
   if new.status<>'shipped' then raise exception 'gc_loading_incomplete'; end if;
   if (old.origin=any(public.gc_depots(new.updated_by))) is not true then raise exception 'gc_forbidden'; end if;
   balance:=public.gc_loading_balance_v1(old.id);
   if (balance->>'ready')::boolean is not true then
     -- The only way past an unfinished scan is a reason saved for this same pass and manager.
     select dispatched_at into sent from public.gc_loading_departures
       where load_id=old.id and pass=old.loading_pass and actor=new.updated_by and reason is not null;
     if not found then raise exception 'gc_loading_incomplete'; end if;
     new.shipped_at:=sent;
     return new;
   end if;
   new.shipped_at:=clock_timestamp();
   insert into public.gc_loading_departures(load_id,pass,actor,dispatched_at,units)
     values(old.id,old.loading_pass,new.updated_by,new.shipped_at,(balance->>'checked')::int);
 elsif new.status='receiving' and old.status<>'receiving' then
   if old.status<>'shipped' or exists(select 1 from public.cargo_parcels where load_id=old.id and erbil_scanned_at is not null)
      or exists(select 1 from public.cargo_load_items where load_id=old.id and (erbil_arrived_at is not null or delivered_at is not null))
      then raise exception 'gc_loading_changed'; end if;
   update public.gc_loading_checks set voided_at=clock_timestamp(),reason='reopened',voided_by=new.updated_by
    where load_id=old.id and pass=old.loading_pass and voided_at is null;
   new.loading_pass:=old.loading_pass+1;
   new.shipped_at:=null;
 end if;
 return new;
end $$;

create or replace function private.gc_recheck_loading() returns trigger language plpgsql security invoker set search_path='' as $$
declare lid uuid; dest text; current_status text; current_pass integer; old_unit uuid;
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
   -- Keep historical loads, and loads sent with a reason, editable: their counts were not verified.
   if exists(select 1 from public.gc_loading_checks h where h.load_id=lid and h.pass=current_pass and h.voided_at is null)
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

create or replace function public.gc_loading_board_v1(p_load uuid,p_actor uuid,p_tab text,p_skip int)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare trip public.cargo_loads; totals jsonb; entries jsonb;
begin
 select * into trip from public.cargo_loads where id=p_load;
 if not found or (trip.origin=any(public.gc_depots(p_actor))) is not true then raise exception 'gc_forbidden'; end if;
 if p_tab is null or p_tab not in ('missing','checked','issues') or p_skip is null or p_skip not between 0 and 10000000 then
   raise exception 'gc_loading_invalid'; end if;
 -- A destination scan or delivery is not an origin hold. Show the original result,
 -- including the dispatching operator, without treating legacy loads as missing.
 if trip.status<>'receiving' then
   select jsonb_build_object('expected',coalesce(d.expected,d.units),'registered',coalesce(d.expected,d.units),'checked',d.units,
     'held',coalesce(d.held,0),'problems',coalesce(d.problems,0),'unlabelled',0,'ready',false,
     'departure',d.dispatched_at,'dispatcher',s.full_name,'reason',d.reason)
   into totals from public.gc_loading_departures d join public.staff s on s.id=d.actor
     where d.load_id=p_load and d.pass=trip.loading_pass;
   if not found or p_tab<>'checked' then
     return coalesce(totals,'{"expected":0,"registered":0,"checked":0,"held":0,"problems":0,"unlabelled":0,"ready":false}'::jsonb)
       ||jsonb_build_object('pass',trip.loading_pass,'status',trip.status,'tab',p_tab,'skip',p_skip,'more',false,'rows','[]'::jsonb);
   end if;
 else
   totals:=public.gc_loading_balance_v1(p_load);
 end if;
 if p_tab='issues' then
   select coalesce(jsonb_agg(to_jsonb(t)),'[]') into entries from (
     select item_id,gc_code,customer_label,item_type,expected,registered,boxes,issue
     from public.gc_loading_lines where load_id=p_load and issue is not null order by item_id limit 51 offset p_skip
   ) t;
 else
   select coalesce(jsonb_agg(to_jsonb(t)),'[]') into entries from (
     select u.tracking,u.gc_code,u.item_id,u.member_count,u.kind,(trip.status='receiving' and u.blocked) as blocked,u.mark,u.scanned_at,s.full_name as operator,
       i.item_type,i.customer_label
     from public.gc_loading_units u join public.cargo_load_items i on i.id=u.item_id
     left join public.staff s on s.id=u.actor
     where u.load_id=p_load and ((p_tab='missing' and u.mark is null) or (p_tab='checked' and u.mark is not null))
     order by u.blocked desc,u.scanned_at desc,u.tracking limit 51 offset p_skip
   ) t;
 end if;
 return totals||jsonb_build_object('pass',trip.loading_pass,'status',trip.status,'tab',p_tab,'skip',p_skip,
   'more',jsonb_array_length(entries)>50,'rows',entries-50);
end $$;

create function public.gc_dispatch_with_reason_v1(p_load uuid,p_actor uuid,p_pass integer,p_reason text)
returns public.cargo_loads language plpgsql security invoker set search_path='' as $$
declare trip public.cargo_loads; balance jsonb; why text:=btrim(regexp_replace(coalesce(p_reason,''),'\s+',' ','g'));
begin
 -- The same parent lock as scanning, receiving, packing and dispatch.
 select * into trip from public.cargo_loads where id=p_load for update;
 if not found or (trip.origin=any(public.gc_depots(p_actor))) is not true
   or not exists(select 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin'))
   then raise exception 'gc_forbidden'; end if;
 if trip.origin not in ('dubai','china') then raise exception 'gc_loading_invalid'; end if;
 if trip.status<>'receiving' or trip.loading_pass is distinct from p_pass then raise exception 'gc_loading_changed'; end if;
 if char_length(why) not between 5 and 500 then raise exception 'gc_loading_reason'; end if;
 if not exists(select 1 from public.cargo_load_items where load_id=p_load) then raise exception 'gc_loading_incomplete'; end if;
 balance:=public.gc_loading_balance_v1(p_load);
 if (balance->>'ready')::boolean is not true then
   insert into public.gc_loading_departures(load_id,pass,actor,dispatched_at,units,reason,expected,held,problems)
     values(p_load,p_pass,p_actor,clock_timestamp(),(balance->>'checked')::int,why,
       (balance->>'expected')::int,(balance->>'held')::int,(balance->>'problems')::int);
 end if;
 update public.cargo_loads set status='shipped',updated_by=p_actor where id=p_load returning * into trip;
 return trip;
end $$;
revoke all on function public.gc_dispatch_with_reason_v1(uuid,uuid,int,text) from public,anon,authenticated,service_role;
grant execute on function public.gc_dispatch_with_reason_v1(uuid,uuid,int,text) to service_role;
