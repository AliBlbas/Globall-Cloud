\ir packing-fixture.sql
alter table public.gc_transit_board add column eta_day date, add column estimated boolean;
alter table public.cargo_load_items add column customer_key text generated always as (directory_customer_id::text) stored,
  add column delivery_photos jsonb default '[]', add column delivery_receiver text,add column delivery_driver text,add column updated_by uuid;
update public.customer_directory set auth_user_id=case when id=fixture.id(71) then fixture.id(771) else fixture.id(772) end;
insert into public.gc_transit_board(kind,id,eta_day,estimated) values('load',fixture.id(51),current_date+2,true);

-- Same delivery routine as 20261212122709_cargo_scan_delivery_payments.sql.
create or replace function public.cargo_deliver_v1(
  p_item_ids uuid[], p_actor uuid, p_driver text, p_receiver text, p_photos jsonb
)
returns setof public.cargo_load_items
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
  v_keys integer;
begin
  if coalesce(array_length(p_item_ids, 1), 0) = 0 then
    raise exception 'cargo_item_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.cargo_load_items where id = any(p_item_ids) order by id for update;
  select count(*), count(distinct customer_key) into v_count, v_keys
    from public.cargo_load_items where id = any(p_item_ids);
  if v_count <> (select count(distinct x) from unnest(p_item_ids) x) then
    raise exception 'cargo_item_not_found' using errcode = 'P0002';
  end if;
  if v_keys > 1 then
    raise exception 'cargo_mixed_customers' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.cargo_load_items where id = any(p_item_ids) and erbil_arrived_at is null) then
    raise exception 'cargo_not_arrived' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.cargo_load_items where id = any(p_item_ids) and delivered_at is not null) then
    raise exception 'cargo_already_delivered' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.cargo_load_items i join public.cargo_loads l on l.id = i.load_id
    where i.id = any(p_item_ids) and l.status = 'closed'
  ) then
    raise exception 'cargo_load_closed' using errcode = 'P0001';
  end if;

  update public.cargo_parcels
    set delivered_at = now(), delivered_by = p_actor
    where item_id = any(p_item_ids) and delivered_at is null;

  return query
  update public.cargo_load_items as i set
    delivered_at = now(),
    delivered_by = p_actor,
    delivery_driver = coalesce(nullif(btrim(coalesce(p_driver, '')), ''), i.delivery_driver),
    delivery_receiver = nullif(btrim(coalesce(p_receiver, '')), ''),
    delivery_photos = i.delivery_photos || coalesce(p_photos, '[]'::jsonb),
    updated_by = p_actor
  where i.id = any(p_item_ids)
  returning i.*;
end;
$$;
-- Driver fixture isolates the existing trip gate and evidence validator from code verification.
create table public.gc_trip_stops(id uuid,trip_id uuid,item_id uuid);
insert into public.gc_trip_stops values(fixture.id(811),fixture.id(810),fixture.id(61));
grant select on public.gc_trip_stops to service_role;
create function public.gc_trip_check(uuid,uuid,uuid,text,uuid,int,jsonb) returns boolean language plpgsql as $$
begin
 if $1<>fixture.id(6) or $3<>fixture.id(810) or $4<>'delivered' or $5<>fixture.id(811) or $6<>1 then raise exception 'gc_forbidden'; end if;
 return false;
end $$;
create function public.gc_trip_update(uuid,uuid,uuid,text,uuid,int,jsonb) returns uuid language plpgsql as $$
begin
 if $7->>'photo' is null or $7 ? 'pin' then raise exception 'gc_invalid'; end if;
 perform 1 from public.cargo_deliver_v1(array[fixture.id(61)],$1,null,'Driver test',jsonb_build_array($7));
 return $2;
end $$;
