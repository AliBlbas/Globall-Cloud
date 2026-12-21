-- Origin loading is a separate physical scan. No changes to receipts, bills or stock counts.
alter table public.cargo_loads add column loading_pass integer not null default 1 check (loading_pass>0);
create table public.gc_loading_checks (
 id uuid primary key default gen_random_uuid(),
 load_id uuid not null,
 pass integer not null check (pass>0),
 unit_id uuid not null,
 tracking text not null,
 item_id uuid not null,
 actor uuid not null references public.staff(id),
 scanned_at timestamptz not null default clock_timestamp(),
 voided_at timestamptz,
 reason text check (reason in ('unloaded','repacked','changed','hold','reopened')),
 voided_by uuid references public.staff(id),
 check ((voided_at is null) = (reason is null))
);
alter table public.gc_loading_checks enable row level security;
revoke all on public.gc_loading_checks from public,anon,authenticated,service_role;
grant select,insert on public.gc_loading_checks to service_role;
grant update(voided_at,reason,voided_by) on public.gc_loading_checks to service_role;
create policy loading_server on public.gc_loading_checks to service_role using(true) with check(true);
create unique index gc_loaded_once on public.gc_loading_checks(load_id,pass,unit_id) where voided_at is null;
create index gc_loading_unit_history on public.gc_loading_checks(unit_id) where voided_at is null;
create index gc_loading_item_history on public.gc_loading_checks(item_id) where voided_at is null;
create index gc_loading_staff on public.gc_loading_checks(actor,scanned_at);
create index gc_loading_void_actor on public.gc_loading_checks(voided_by) where voided_by is not null;
create index gc_loading_time on public.gc_loading_checks(scanned_at);

-- A shared carton belongs to its anchor once, even if the waybills span many goods types.
create view public.gc_outbound_units with (security_invoker=true) as
 select p.load_id,p.item_id,p.id as unit_id,p.tracking_number as tracking,p.gc_code,1 as member_count,
   p.kind,p.delivered_at is not null or p.erbil_scanned_at is not null as moved
 from public.cargo_parcels p where p.packed_carton_id is null
 union all
 select c.load_id,c.item_id,c.id,c.code,c.gc_code,c.parcel_count,'packed',c.erbil_scanned_at is not null
 from public.cargo_packed_cartons c where c.reopened_at is null;
create view public.gc_loading_units with (security_invoker=true) as
 select u.*,l.loading_pass,h.id as mark,h.actor,h.scanned_at,
    (u.moved or coalesce(s.kind in ('hold','damage'),false)) as blocked
 from public.gc_outbound_units u join public.cargo_loads l on l.id=u.load_id
 left join public.gc_loading_checks h on h.unit_id=u.unit_id and h.load_id=u.load_id and h.pass=l.loading_pass
   and h.tracking=u.tracking and h.item_id=u.item_id and h.voided_at is null
 left join lateral (select e.kind from public.gc_stock_events e
   where e.parcel_id=u.unit_id and e.depot=l.origin and e.kind<>'move' order by e.created_at desc,e.id limit 1) s on true;
-- Include unlabelled rows. Unknown and conflicting quantities must be fixed at the source.
create view public.gc_loading_lines with (security_invoker=true) as
 select i.load_id,i.id as item_id,i.gc_code,i.item_type,i.customer_label,
   (i.expected-i.shared) as expected,(i.registered-i.shared) as registered,i.boxes,
   greatest(0,i.expected-i.registered) as unlabelled,
   case when i.erbil_arrived_at is not null or i.delivered_at is not null then 'moved'
        when i.expected=0 then 'unknown'
        when i.expected>i.registered then 'unlabelled'
        when i.packed_parcels=0 and i.boxes>0 and i.registered>i.boxes then 'extra'
   end as issue
 from public.gc_erbil_receipt_lines i;
revoke all on public.gc_outbound_units,public.gc_loading_units,public.gc_loading_lines from public,anon,authenticated,service_role;
grant select on public.gc_outbound_units,public.gc_loading_units,public.gc_loading_lines to service_role;

create function public.gc_loading_balance_v1(p_load uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 with physical as (
   select count(*) as total,count(mark) as checked,count(*) filter(where blocked) as held
   from public.gc_loading_units where load_id=p_load
 ), lines as (
   select count(*) as rows,coalesce(sum(expected),0) as expected,count(*) filter(where issue is not null) as problems,
     coalesce(sum(unlabelled),0) as unlabelled
   from public.gc_loading_lines where load_id=p_load
 )
 select jsonb_build_object('expected',greatest(total,expected),'registered',total,'checked',checked,
  'held',held,'problems',problems,'unlabelled',unlabelled,
  'ready',total>0 and rows>0 and total=checked and total=expected and held=0 and problems=0)
 from physical,lines
$$;

-- Keep the staff member and the verified total even after other staff edit the load.
create table public.gc_loading_departures (
  load_id uuid not null, pass int not null, actor uuid not null references public.staff(id),
  dispatched_at timestamptz not null, units int not null check(units>0),primary key(load_id,pass)
);
create index gc_departure_staff on public.gc_loading_departures(actor);
create index gc_departure_time on public.gc_loading_departures(dispatched_at);
alter table public.gc_loading_departures enable row level security;
revoke all on public.gc_loading_departures from public,anon,authenticated,service_role;
grant select,insert on public.gc_loading_departures to service_role;
create policy gc_departure_server on public.gc_loading_departures to service_role using(true) with check(true);

create function public.gc_loading_board_v1(p_load uuid,p_actor uuid,p_tab text,p_skip int)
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
   select jsonb_build_object('expected',d.units,'registered',d.units,'checked',d.units,
     'held',0,'problems',0,'unlabelled',0,'ready',false,'departure',d.dispatched_at,'dispatcher',s.full_name)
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

-- One parent lock serializes loading, receiving, packing, reopening and dispatch.
-- Neither a stale browser nor a second handset can count a unit twice.
create function public.gc_check_loading_v1(p_load uuid,p_actor uuid,p_pass integer,p_tracking text,p_undo uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare trip public.cargo_loads; unit record; mark public.gc_loading_checks; outer_label text; result text; qty bigint;
begin
 if p_tracking is null or p_tracking!~'^[A-Z0-9][A-Z0-9._/-]{3,59}$' then raise exception 'gc_loading_invalid'; end if;
 select * into trip from public.cargo_loads where id=p_load for update;
 if not found or (trip.origin=any(public.gc_depots(p_actor))) is not true then raise exception 'gc_forbidden'; end if;
 if trip.status<>'receiving' or trip.loading_pass is distinct from p_pass then raise exception 'gc_loading_changed'; end if;
 select * into unit from public.gc_loading_units where tracking=p_tracking;
 if not found then
   select c.code into outer_label from public.cargo_parcels p join public.cargo_packed_cartons c on c.id=p.packed_carton_id
     where p.tracking_number=p_tracking and p.load_id=p_load and c.reopened_at is null;
   if found then return jsonb_build_object('result','inner','outer',outer_label); end if;
   if exists(select 1 from public.cargo_parcels where tracking_number=p_tracking)
     then return jsonb_build_object('result','other'); end if;
   return jsonb_build_object('result','unknown');
 end if;
 if unit.load_id<>p_load then return jsonb_build_object('result','other'); end if;
 if p_undo is not null then
   update public.gc_loading_checks set voided_at=clock_timestamp(),reason='unloaded',voided_by=p_actor
   where id=p_undo and id=unit.mark and voided_at is null returning * into mark;
   if not found then raise exception 'gc_loading_changed'; end if;
   result:='unloaded';
 elsif unit.blocked then return jsonb_build_object('result','held');
 elsif unit.mark is not null then
   result:='duplicate';
   select * into mark from public.gc_loading_checks where id=unit.mark;
 else
   insert into public.gc_loading_checks(load_id,pass,unit_id,tracking,item_id,actor)
    values(p_load,p_pass,unit.unit_id,p_tracking,unit.item_id,p_actor) returning * into mark;
   result:='loaded';
 end if;
 select count(*) into qty from public.gc_loading_checks where load_id=p_load and pass=p_pass and voided_at is null;
 return jsonb_build_object('result',result,'pass',p_pass,'checked',qty,'mark',mark.id,'at',mark.scanned_at,
   'code',p_tracking,'gc',unit.gc_code,'members',unit.member_count);
end $$;

-- A slow radio can leave several physical scans queued behind the first one.
-- Keep their order and return a verdict for every label under a single trip lock.
create function public.gc_check_loading_batch_v1(p_load uuid,p_actor uuid,p_pass int,p_codes text[])
returns jsonb language plpgsql security invoker set search_path='' as $$
declare label text; verdict jsonb; replies jsonb:='[]';
begin
  if p_codes is null or array_ndims(p_codes)<>1 or cardinality(p_codes) not between 2 and 16
    or cardinality(p_codes)<>(select count(distinct t) from unnest(p_codes) as t)
    then raise exception 'gc_loading_invalid'; end if;
  foreach label in array p_codes loop
    verdict:=public.gc_check_loading_v1(p_load,p_actor,p_pass,label,null);
    replies:=replies||jsonb_build_array(jsonb_build_object('code',label,'scan',verdict));
  end loop;
  return replies;
end $$;
revoke all on function public.gc_check_loading_batch_v1(uuid,uuid,int,text[]) from public,anon,authenticated;
grant execute on function public.gc_check_loading_batch_v1(uuid,uuid,int,text[]) to service_role;

revoke all on function public.gc_loading_balance_v1(uuid),public.gc_loading_board_v1(uuid,uuid,text,int),
 public.gc_check_loading_v1(uuid,uuid,int,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.gc_loading_balance_v1(uuid),public.gc_loading_board_v1(uuid,uuid,text,int),
 public.gc_check_loading_v1(uuid,uuid,int,text,uuid) to service_role;

-- Revoke an earlier scan when the physical unit changes. Keep the immutable evidence.
create function private.gc_recheck_loading() returns trigger language plpgsql security invoker set search_path='' as $$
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
   -- Keep historical, pre-rollout loads editable under their previous rules.
   if exists(select 1 from public.gc_loading_checks h where h.load_id=lid and h.pass=current_pass and h.voided_at is null) then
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
revoke all on function private.gc_recheck_loading() from public,anon,authenticated;
create trigger gc_loading_stock before insert on public.gc_stock_events
 for each row execute function private.gc_recheck_loading();
create trigger gc_loading_parcel before insert or delete or update of
 tracking_number,item_id,load_id,directory_customer_id,gc_code,kind,packed_carton_id on public.cargo_parcels
 for each row execute function private.gc_recheck_loading();
create trigger gc_loading_item before insert or delete or update of
 boxes,pieces,load_id,directory_customer_id,gc_code,customer_label,item_type on public.cargo_load_items
 for each row execute function private.gc_recheck_loading();

-- This check also applies to legacy clients calling set_load_status directly.
create function private.gc_loading_gate() returns trigger language plpgsql security invoker set search_path='' as $$
declare balance jsonb;
begin
 if new.loading_pass is distinct from old.loading_pass then raise exception 'gc_loading_changed'; end if;
 if old.origin not in ('dubai','china') then return new; end if;
 if old.status='receiving' and new.status<>'receiving' then
   if new.status<>'shipped' then raise exception 'gc_loading_incomplete'; end if;
   if (old.origin=any(public.gc_depots(new.updated_by))) is not true then raise exception 'gc_forbidden'; end if;
   balance:=public.gc_loading_balance_v1(old.id);
   if (balance->>'ready')::boolean is not true then raise exception 'gc_loading_incomplete'; end if;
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
revoke all on function private.gc_loading_gate() from public,anon,authenticated;
