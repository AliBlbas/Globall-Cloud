-- A sealed carton is an outer shipping label, not another parcel or a sale.
-- Keep the original courier numbers, photos, quantities, rates and payments.
-- Reopening retires the old label while retaining an immutable membership record.
create table public.cargo_packed_cartons (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  code text not null unique check (code ~ '^(GC-[1-9][0-9]{1,5}|GCN)-[0-9A-F]{12}-C001$'),
  load_id uuid not null,
  item_id uuid not null,
  directory_customer_id uuid not null,
  gc_code text not null,
  sealed_by uuid not null,
  sealed_at timestamptz not null default now(),
  member_ids uuid[] not null,
  tracking_numbers text[] not null,
  item_ids uuid[] not null,
  parcel_count integer generated always as (cardinality(member_ids)) stored,
  reopened_at timestamptz,
  reopened_by uuid,
  erbil_scanned_at timestamptz,
  erbil_scanned_by uuid,
  check (cardinality(member_ids) between 1 and 5000 and cardinality(tracking_numbers) = cardinality(member_ids)),
  check (cardinality(item_ids) between 1 and cardinality(member_ids) and item_id = any(item_ids)),
  check ((reopened_at is null) = (reopened_by is null)),
  check ((erbil_scanned_at is null) = (erbil_scanned_by is null)),
  check (reopened_at is null or erbil_scanned_at is null)
);
-- The snapshot above also survives corrections to unsealed source records.
-- The live link is an indexed FK. No backfill or change to earlier receipts.
alter table public.cargo_parcels add column packed_carton_id uuid references public.cargo_packed_cartons(id);
create index cargo_parcels_packed_idx on public.cargo_parcels(packed_carton_id, item_id) where packed_carton_id is not null;
create index cargo_packed_by_customer on public.cargo_packed_cartons(load_id, directory_customer_id, sealed_at) where reopened_at is null;
alter table public.cargo_packed_cartons enable row level security;
revoke all on public.cargo_packed_cartons from public, anon, authenticated, service_role;
grant select, insert on public.cargo_packed_cartons to service_role;
grant update(reopened_at,reopened_by,erbil_scanned_at,erbil_scanned_by) on public.cargo_packed_cartons to service_role;
create policy cargo_packed_backend on public.cargo_packed_cartons to service_role using(true) with check(true);

-- Prevent a carrier or old-style sticker from ever reusing an outer label.
-- The same transaction lock is taken when a new outer code is allocated.
create function private.gc_protect_carton_member() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  box public.cargo_packed_cartons;
begin
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.tracking_number is distinct from old.tracking_number) then
    if new.tracking_number ~ '^(GC-[1-9][0-9]{1,5}|GCN)-[0-9A-F]{12}-C001$' then
      perform pg_advisory_xact_lock(hashtextextended('gc:pack-code:'||new.tracking_number,0));
      if exists(select 1 from public.cargo_packed_cartons where code=new.tracking_number) then
        raise exception 'cargo_parcel_duplicate' using errcode='23505';
      end if;
    end if;
  end if;
  if tg_op='DELETE' then
    if old.packed_carton_id is not null then raise exception 'cargo_packed_member'; end if;
    return old;
  end if;
  if tg_op='UPDATE' and old.packed_carton_id is not null then
    if (old.id,old.tracking_number,old.item_id,old.load_id,old.directory_customer_id,old.gc_code,old.kind)
       is distinct from (new.id,new.tracking_number,new.item_id,new.load_id,new.directory_customer_id,new.gc_code,new.kind)
       then raise exception 'cargo_packed_member'; end if;
    if new.packed_carton_id is distinct from old.packed_carton_id and
       (new.packed_carton_id is not null or not exists (select 1 from public.cargo_packed_cartons where id=old.packed_carton_id and reopened_at is not null))
       then raise exception 'cargo_packed_member'; end if;
  end if;
  if new.packed_carton_id is null then return new; end if;
  select * into box from public.cargo_packed_cartons where id=new.packed_carton_id and reopened_at is null;
  if not found or new.kind is distinct from 'carrier' or new.directory_customer_id is distinct from box.directory_customer_id
     or new.gc_code is distinct from box.gc_code or new.load_id is distinct from box.load_id or not (new.id=any(box.member_ids))
     or not (new.item_id=any(box.item_ids)) then raise exception 'cargo_packed_member'; end if;
  -- A single inner code must not receive any part of a sealed carton, even
  -- through a legacy writer. A delivery still follows the existing line rules.
  if (new.erbil_scanned_at,new.erbil_scanned_by) is distinct from (box.erbil_scanned_at,box.erbil_scanned_by) then
    raise exception 'cargo_scan_outer_label';
  end if;
  if new.delivered_at is not null then
    if box.erbil_scanned_at is null then raise exception 'cargo_packed_not_received'; end if;
    perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||box.id::text,0));
    if (select kind from public.gc_stock_events where parcel_id=box.id and depot='hawler' and kind<>'move'
        order by created_at desc,id limit 1) in ('hold','damage') then raise exception 'gc_blocked'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.gc_protect_carton_member() from public,anon,authenticated;
create trigger gc_protect_carton_member before insert or delete or update of
  id,tracking_number,item_id,load_id,directory_customer_id,gc_code,kind,packed_carton_id,erbil_scanned_at,erbil_scanned_by,delivered_at
on public.cargo_parcels for each row execute function private.gc_protect_carton_member();

create function private.gc_protect_carton_line() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  box record;
begin
  if (old.load_id, old.directory_customer_id, old.gc_code) is distinct from (new.load_id,new.directory_customer_id,new.gc_code)
     and exists(select 1 from public.cargo_parcels where item_id=old.id and packed_carton_id is not null)
     then raise exception 'cargo_packed_member'; end if;
  -- Some clients mark the line before updating the individual waybills.
  -- Reject an early/blocked handover before either change can commit.
  if old.delivered_at is null and new.delivered_at is not null then
    for box in select distinct b.id,b.erbil_scanned_at from public.cargo_packed_cartons b
        join public.cargo_parcels p on p.packed_carton_id=b.id where p.item_id=old.id order by b.id loop
      if box.erbil_scanned_at is null then raise exception 'cargo_packed_not_received'; end if;
      perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||box.id::text,0));
      if (select kind from public.gc_stock_events where parcel_id=box.id and depot='hawler' and kind<>'move'
          order by created_at desc,id limit 1) in ('hold','damage') then raise exception 'gc_blocked'; end if;
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function private.gc_protect_carton_line() from public,anon,authenticated;
create trigger gc_protect_carton_line before update of load_id,directory_customer_id,gc_code,delivered_at
on public.cargo_load_items for each row execute function private.gc_protect_carton_line();

-- A manager can correct a line from the original line editor. Keep its
-- packed labels in step even when that editor writes only the line.
create function private.gc_sync_packed_delivery() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  update public.cargo_parcels set delivered_at=new.delivered_at, delivered_by=new.delivered_by
    where item_id=new.id and packed_carton_id is not null
      and (delivered_at,delivered_by) is distinct from (new.delivered_at,new.delivered_by);
  return new;
end;
$$;
revoke all on function private.gc_sync_packed_delivery() from public,anon,authenticated;
create trigger gc_sync_packed_delivery after update of delivered_at on public.cargo_load_items
  for each row when (old.delivered_at is distinct from new.delivered_at)
  execute function private.gc_sync_packed_delivery();

-- Serialize with origin intake and dispatch. A retry with the same intent
-- returns the same code. A stale or mixed selection never packs a subset.
create function public.cargo_seal_carton_v1(
  p_load_id uuid, p_item_id uuid, p_customer_id uuid, p_gc text,
  p_trackings text[], p_request uuid, p_actor uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  shipment public.cargo_loads;
  box public.cargo_packed_cartons;
  keys text[];
  ids uuid[];
  lines uuid[];
  n int;
  part uuid;
  label text;
  matches boolean;
begin
  if p_request is null or p_customer_id is null or p_gc is null or p_gc !~ '^GC-[A-Z0-9-]{2,30}$'
    or coalesce(cardinality(p_trackings),0) not between 1 and 5000 or array_ndims(p_trackings)<>1
    then raise exception 'cargo_pack_invalid' using errcode='22023'; end if;
  select array_agg(distinct code order by code) into keys from unnest(p_trackings) code
    where code ~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$';
  if cardinality(keys) is distinct from cardinality(p_trackings) then raise exception 'cargo_pack_invalid' using errcode='22023'; end if;
  select * into shipment from public.cargo_loads where id=p_load_id for update;
  if not found or (shipment.origin=any(public.gc_depots(p_actor))) is not true then raise exception 'gc_forbidden'; end if;
  select * into box from public.cargo_packed_cartons where request_id=p_request;
  if found then
    if box.load_id=p_load_id and box.item_id=p_item_id and box.directory_customer_id=p_customer_id and box.gc_code=p_gc
      and box.sealed_by=p_actor and box.tracking_numbers=keys and box.reopened_at is null
      then return jsonb_build_object('carton',to_jsonb(box),'created',false); end if;
    raise exception 'cargo_pack_changed';
  end if;
  if shipment.status is distinct from 'receiving' or shipment.shipped_at is not null then raise exception 'cargo_pack_departed'; end if;
  perform 1 from public.customer_directory where id=p_customer_id and gc_code=p_gc and is_active is not false for share;
  if not found then raise exception 'cargo_pack_customer'; end if;
  -- Lock the customer's selected lines in the same order as delivery.
  perform 1 from public.cargo_load_items i where i.load_id=p_load_id and i.directory_customer_id=p_customer_id
    and exists(select 1 from public.cargo_parcels p where p.item_id=i.id and p.tracking_number=any(keys))
    order by i.id for update;
  perform 1 from public.cargo_parcels p where p.load_id=p_load_id and p.tracking_number=any(keys)
    order by p.id for update;
  select array_agg(p.id order by p.id),array_agg(distinct p.item_id order by p.item_id),
    bool_and(p.kind='carrier' and p.packed_carton_id is null and p.erbil_scanned_at is null and p.delivered_at is null
      and p.directory_customer_id is not distinct from p_customer_id and p.gc_code is not distinct from p_gc
      and i.directory_customer_id is not distinct from p_customer_id and i.gc_code is not distinct from p_gc
      and i.erbil_arrived_at is null and i.delivered_at is null)
    into ids,lines,matches
    from public.cargo_parcels p join public.cargo_load_items i on i.id=p.item_id and i.load_id=p.load_id
    where p.load_id=p_load_id and p.tracking_number=any(keys);
  if matches is not true or cardinality(ids)<>cardinality(keys) or (p_item_id=any(lines)) is not true
    then raise exception 'cargo_pack_changed'; end if;
  foreach part in array ids loop
    perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||part::text,0));
  end loop;
  if exists(select 1 from unnest(ids) u(k) where
    (select kind from public.gc_stock_events e where e.parcel_id=u.k and e.depot=shipment.origin and e.kind<>'move'
     order by e.created_at desc,e.id limit 1) in ('hold','damage')) then raise exception 'cargo_pack_blocked'; end if;
  loop
    label:=(case when p_gc ~ '^GC-[1-9][0-9]{1,5}$' then p_gc else 'GCN' end)||'-'||
      upper(left(replace(gen_random_uuid()::text,'-',''),12))||'-C001';
    perform pg_advisory_xact_lock(hashtextextended('gc:pack-code:'||label,0));
    exit when not exists(select 1 from public.cargo_parcels where tracking_number=label)
      and not exists(select 1 from public.cargo_packed_cartons where code=label);
  end loop;
  insert into public.cargo_packed_cartons(request_id,code,load_id,item_id,directory_customer_id,gc_code,sealed_by,member_ids,tracking_numbers,item_ids)
    values(p_request,label,p_load_id,p_item_id,p_customer_id,p_gc,p_actor,ids,keys,lines) returning * into box;
  update public.cargo_parcels set packed_carton_id=box.id where id=any(ids) and packed_carton_id is null;
  get diagnostics n=row_count;
  if n<>box.parcel_count then raise exception 'cargo_pack_changed'; end if;
  return jsonb_build_object('carton',to_jsonb(box),'created',true);
end;
$$;
create function public.cargo_reopen_carton_v1(p_load_id uuid,p_carton_id uuid,p_code text,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  shipment public.cargo_loads;
  box public.cargo_packed_cartons;
  n int;
begin
  select * into shipment from public.cargo_loads where id=p_load_id for update;
  if not found or (shipment.origin=any(public.gc_depots(p_actor))) is not true then raise exception 'gc_forbidden'; end if;
  select * into box from public.cargo_packed_cartons where id=p_carton_id and load_id=p_load_id and code=p_code for update;
  if not found then raise exception 'cargo_pack_changed'; end if;
  if box.reopened_at is not null then return jsonb_build_object('reopened',false); end if;
  if shipment.status is distinct from 'receiving' or shipment.shipped_at is not null or box.erbil_scanned_at is not null
    then raise exception 'cargo_pack_departed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||box.id::text,0));
  if (select kind from public.gc_stock_events where parcel_id=box.id and depot=shipment.origin and kind<>'move'
    order by created_at desc,id limit 1) in ('hold','damage') then raise exception 'cargo_pack_blocked'; end if;
  update public.cargo_packed_cartons set reopened_at=now(),reopened_by=p_actor where id=box.id;
  update public.cargo_parcels set packed_carton_id=null where packed_carton_id=box.id and erbil_scanned_at is null
    and delivered_at is null and id=any(box.member_ids);
  get diagnostics n=row_count;
  if n<>box.parcel_count then raise exception 'cargo_pack_changed'; end if;
  return jsonb_build_object('reopened',true,'parcel_count',n);
end;
$$;

revoke all on function public.cargo_seal_carton_v1(uuid,uuid,uuid,text,text[],uuid,uuid),
  public.cargo_reopen_carton_v1(uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.cargo_seal_carton_v1(uuid,uuid,uuid,text,text[],uuid,uuid),
  public.cargo_reopen_carton_v1(uuid,uuid,text,uuid) to service_role;

-- One physical receipt per outer label on the load. A carton may span
-- multiple product lines of this customer. Each such line gets its own
-- receipt progress and only the anchor contributes to combined totals.
create view public.gc_cargo_packing_rows with (security_invoker=true) as
select p.id,p.load_id,p.item_id,p.directory_customer_id,p.gc_code,p.tracking_number,p.carrier,p.kind,
  p.carton_no,p.carton_total,p.received_on,p.read_method,p.created_at,p.erbil_scanned_at,p.delivered_at,
  p.packed_carton_id,b.code as packed_code,b.sealed_at,b.parcel_count as packed_count,b.item_id as packed_anchor,
  cardinality(b.item_ids)>1 as mixed_types
from public.cargo_parcels p left join public.cargo_packed_cartons b on b.id=p.packed_carton_id;
revoke all on public.gc_cargo_packing_rows from public,anon,authenticated,service_role;
grant select on public.gc_cargo_packing_rows to service_role;

create or replace view public.gc_erbil_receipt_lines with (security_invoker=true) as
select i.*, greatest(coalesce(i.boxes,0)-p.packed_parcels+p.packed_cartons,p.registered) as expected,
  p.registered,p.scanned,p.delivered,p.packed_parcels,p.packed_cartons,p.shared,p.shared_scanned,p.shared_delivered,
  greatest(case when p.packed_parcels>0 then p.loose_stickers else 0 end,coalesce(i.boxes,0)-p.packed_parcels)
    +p.packed_cartons-p.shared as physical_boxes,p.pending_packed
from public.cargo_load_items i
cross join lateral (
  select count(*) filter(where packed_carton_id is null)+count(distinct packed_carton_id) as registered,
    count(erbil_scanned_at) filter(where packed_carton_id is null)+count(distinct packed_carton_id) filter(where erbil_scanned_at is not null) as scanned,
    count(delivered_at) filter(where packed_carton_id is null)+count(distinct packed_carton_id) filter(where delivered_at is not null) as delivered,
    count(packed_carton_id) as packed_parcels,count(distinct packed_carton_id) as packed_cartons,
    count(distinct packed_carton_id) filter(where erbil_scanned_at is null) as pending_packed,
    count(*) filter(where kind='sticker') as loose_stickers,
    count(distinct packed_carton_id) filter(where packed_anchor<>item_id) as shared,
    count(distinct packed_carton_id) filter(where packed_anchor<>item_id and erbil_scanned_at is not null) as shared_scanned,
    -- The anchor counts a delivery for the load only after every line of
    -- that carton has left inventory. Individual lines retain their own status.
    count(distinct packed_carton_id) filter(where delivered_at is not null and
      (packed_anchor<>item_id or (mixed_types and exists(select 1 from public.cargo_parcels other
       where other.packed_carton_id=labels.packed_carton_id and other.item_id<>labels.item_id and other.delivered_at is null)))) as shared_delivered
  from public.gc_cargo_packing_rows labels where item_id=i.id and load_id=i.load_id
) p;

create or replace view public.gc_erbil_load_totals with (security_invoker=true) as
select t.*,p.cartons_expected,p.cartons_registered,p.cartons_in_erbil,
  p.cartons_delivered,p.carton_lines_complete,p.carton_lines_unknown,
  p.packed_parcels,p.packed_cartons,p.physical_boxes
from public.cargo_load_totals t cross join lateral (
  select sum(expected-shared)::bigint as cartons_expected,sum(registered-shared)::bigint as cartons_registered,
    sum(scanned-shared_scanned)::bigint as cartons_in_erbil,sum(delivered-shared_delivered)::bigint as cartons_delivered,
    count(*) filter(where expected>0 and scanned=expected) as carton_lines_complete,
    count(*) filter(where expected=0) as carton_lines_unknown,
    sum(packed_parcels)::bigint as packed_parcels,sum(packed_cartons-shared)::bigint as packed_cartons,
    sum(physical_boxes)::bigint as physical_boxes
  from public.gc_erbil_receipt_lines where load_id=t.load_id
) p;

create or replace function public.gc_scan_load_progress(p_load_id uuid, p_item_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with items as (
    select id, expected, registered, scanned, delivered, shared, shared_scanned, packed_parcels, packed_cartons, physical_boxes
    from public.gc_erbil_receipt_lines
    where load_id = p_load_id
  ), totals as (
    select count(*) as lines,
      count(*) filter (where expected = 0) as lines_unknown,
      count(*) filter (where expected > 0 and scanned >= expected) as lines_complete,
      sum(expected - shared) as expected,
      sum(scanned - shared_scanned) as scanned
    from items
  ), waiting as (
    select p.tracking_number, p.kind, p.carton_no, p.carton_total, p.created_at, p.id
    from public.cargo_parcels p
    where p.load_id = p_load_id and p.item_id = p_item_id and p.erbil_scanned_at is null and p.packed_carton_id is null
    union all
    select b.code, 'packed', null, null, b.sealed_at, b.id from public.cargo_packed_cartons b
    where b.load_id=p_load_id and p_item_id=any(b.item_ids) and b.reopened_at is null and b.erbil_scanned_at is null
    order by created_at, id
    limit 60
  )
  select jsonb_build_object(
    'cartons', jsonb_build_object(
      'physical_boxes', i.physical_boxes, 'shared', i.shared,
      'packed_parcels', i.packed_parcels, 'packed_cartons', i.packed_cartons,
      'expected', i.expected, 'registered', i.registered, 'in_erbil', i.scanned,
      'delivered', i.delivered, 'missing', i.expected - i.scanned,
      'unlabelled', greatest(0, i.expected - i.registered),
      'complete', i.expected > 0 and i.scanned >= i.expected,
      'not_scanned', coalesce((
        select jsonb_agg(jsonb_build_object(
          'code', w.tracking_number, 'kind', w.kind,
          'carton_no', w.carton_no, 'carton_total', w.carton_total
        ) order by w.created_at, w.id) from waiting w
      ), '[]'::jsonb)
    ),
    'load_cartons', jsonb_build_object(
      'lines', t.lines, 'lines_complete', t.lines_complete, 'lines_unknown', t.lines_unknown, 'expected', t.expected,
      'in_erbil', t.scanned, 'missing', t.expected - t.scanned
    )
  )
  from items i cross join totals t
  where i.id = p_item_id;
$$;

revoke all on function public.gc_scan_load_progress(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.gc_scan_load_progress(uuid, uuid) to service_role;

-- Check the selected load before writing. For a sealed box the confirmation
-- is bound to its unique label ID, not to any individual courier number.
create or replace function public.cargo_erbil_scan_v2(
  p_tracking text, p_actor uuid, p_expected_load uuid,
  p_confirmed_load uuid, p_confirmed_parcel uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  parcel public.cargo_parcels;
  shipment public.cargo_loads;
  line public.cargo_load_items;
  box public.cargo_packed_cartons;
  expected_code text;
  first_scan boolean;
  just_arrived boolean;
  progress jsonb;
  target uuid;
  target_load uuid;
  carton jsonb;
  stamp timestamptz;
  n integer;
begin
  if p_actor is null or (p_confirmed_load is null) <> (p_confirmed_parcel is null)
    or (p_confirmed_load is not null and (p_expected_load is null or p_expected_load = p_confirmed_load)) then
    raise exception 'cargo_invalid_confirmation' using errcode='22023';
  end if;
  select load_id into target_load from public.cargo_parcels where tracking_number=p_tracking;
  if not found then select load_id into target_load from public.cargo_packed_cartons where code=p_tracking; end if;
  select * into shipment from public.cargo_loads where id=target_load for update;
  if not found then raise exception 'cargo_parcel_not_found' using errcode='P0002'; end if;
  if shipment.status='closed' then raise exception 'cargo_load_closed'; end if;
  if shipment.status not in ('shipped','arrived') then raise exception 'cargo_load_not_shipped'; end if;
  select * into parcel from public.cargo_parcels where tracking_number=p_tracking and load_id=target_load for update;
  if found then
    if parcel.packed_carton_id is not null then
      select code into expected_code from public.cargo_packed_cartons where id=parcel.packed_carton_id and reopened_at is null;
      return jsonb_build_object('outer_required',true,'outer_code',expected_code);
    end if;
    target:=parcel.id;
    stamp:=parcel.erbil_scanned_at;
  else
    select * into box from public.cargo_packed_cartons where code=p_tracking and load_id=target_load for update;
    if not found then raise exception 'cargo_parcel_not_found' using errcode='P0002'; end if;
    if box.reopened_at is not null then raise exception 'cargo_pack_retired'; end if;
    target:=box.id;
    stamp:=box.erbil_scanned_at;
  end if;
  select * into line from public.cargo_load_items where id=coalesce(box.item_id,parcel.item_id) and load_id=target_load;
  if not found then raise exception 'cargo_parcel_not_found' using errcode='P0002'; end if;
  if p_confirmed_load is not null and (shipment.id<>p_confirmed_load or target<>p_confirmed_parcel) then
    raise exception 'cargo_confirmation_changed';
  end if;
  if p_expected_load is not null and shipment.id<>p_expected_load and p_confirmed_load is null then
    select load_code into expected_code from public.cargo_loads where id=p_expected_load;
    if not found then raise exception 'cargo_confirmation_changed'; end if;
    return jsonb_build_object('confirmation_required',true,'tracking_number',p_tracking,
      'parcel_id',target,'expected_load',jsonb_build_object('id',p_expected_load,'load_code',expected_code),
      'actual_load',jsonb_build_object('id',shipment.id,'load_code',shipment.load_code));
  end if;
  first_scan:=stamp is null;
  just_arrived:=first_scan and shipment.status='shipped';
  if box.id is not null then
    perform 1 from public.cargo_parcels where packed_carton_id=box.id order by id for update;
    select count(*) into n from public.cargo_parcels p join public.cargo_load_items i on i.id=p.item_id and i.load_id=p.load_id
      where p.packed_carton_id=box.id and p.id=any(box.member_ids) and p.load_id=target_load
        and p.directory_customer_id=box.directory_customer_id and i.directory_customer_id=box.directory_customer_id
        and i.gc_code=box.gc_code and p.gc_code=box.gc_code and p.erbil_scanned_at is not distinct from stamp
        and (not first_scan or (p.delivered_at is null and i.delivered_at is null));
    if n<>box.parcel_count then raise exception 'cargo_pack_changed'; end if;
    if first_scan then
      perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||box.id::text,0));
      if (select kind from public.gc_stock_events where parcel_id=box.id and depot=shipment.origin and kind<>'move'
          order by created_at desc,id limit 1) in ('damage','hold') then raise exception 'cargo_pack_blocked'; end if;
      stamp:=clock_timestamp();
      update public.cargo_packed_cartons set erbil_scanned_at=stamp,erbil_scanned_by=p_actor where id=box.id;
      update public.cargo_parcels set erbil_scanned_at=stamp,erbil_scanned_by=p_actor where packed_carton_id=box.id;
      get diagnostics n=row_count;
      if n<>box.parcel_count then raise exception 'cargo_pack_changed'; end if;
    end if;
    carton:=jsonb_build_object('parcel_count',box.parcel_count,'item_ids',box.item_ids);
  elsif first_scan then
    stamp:=clock_timestamp();
    update public.cargo_parcels set erbil_scanned_at=stamp,erbil_scanned_by=p_actor where id=parcel.id;
  end if;
  if just_arrived then
    update public.cargo_loads set status='arrived',arrived_at=coalesce(arrived_at,now()),updated_by=p_actor
      where id=shipment.id returning * into shipment;
  end if;
  progress:=public.gc_scan_load_progress(shipment.id,line.id);
  if progress is null then raise exception 'cargo_receipt_progress_missing'; end if;
  return progress || jsonb_build_object(
    'parcel_id',target,'tracking_number',p_tracking,'kind',coalesce(parcel.kind,'packed'),
    'carton_no',parcel.carton_no,'carton_total',parcel.carton_total,'first_scan',first_scan,
    'erbil_scanned_at',stamp,'transport_arrived',just_arrived,'packed',carton,
    'load',to_jsonb(shipment),'item',to_jsonb(line));
end;
$$;
revoke all on function public.cargo_erbil_scan_v2(text,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.cargo_erbil_scan_v2(text,uuid,uuid,uuid,uuid) to service_role;

-- Stock and shortage lists use the outer code while the carton is
-- sealed. Keep all other parcel and pre-alert behaviour unchanged.
create or replace view public.gc_in_depot with (security_invoker=true) as
select p.id as parcel_id,p.tracking_number as tracking,p.kind,coalesce(p.gc_code,i.gc_code) as gc_code,
  p.load_id,l.load_code,l.origin,l.mode,
  case when p.erbil_scanned_at is not null or i.erbil_arrived_at is not null then 'hawler' else l.origin end as depot,
  coalesce((coalesce(p.erbil_scanned_at,i.erbil_arrived_at) at time zone 'Asia/Baghdad')::date,
    p.received_on,(p.created_at at time zone 'Asia/Baghdad')::date) as received
from public.cargo_parcels p join public.cargo_loads l on l.id=p.load_id
join public.cargo_load_items i on i.id=p.item_id and i.load_id=p.load_id
where p.packed_carton_id is null and p.delivered_at is null and i.delivered_at is null and l.status<>'closed'
  and (l.status='receiving' or p.erbil_scanned_at is not null or i.erbil_arrived_at is not null)
union all
select b.id,b.code,'sticker'::text,b.gc_code,b.load_id,l.load_code,l.origin,l.mode,
  case when b.erbil_scanned_at is not null then 'hawler' else l.origin end,
  (coalesce(b.erbil_scanned_at,b.sealed_at) at time zone 'Asia/Baghdad')::date
from public.cargo_packed_cartons b join public.cargo_loads l on l.id=b.load_id
where b.reopened_at is null and l.status<>'closed' and (l.status='receiving' or b.erbil_scanned_at is not null)
  and exists(select 1 from public.cargo_parcels p join public.cargo_load_items i on i.id=p.item_id
    where p.packed_carton_id=b.id and p.delivered_at is null and i.delivered_at is null);

create or replace view public.gc_warehouse_flags with (security_invoker=true) as
with lines as (
  select l.id,l.load_code,l.origin,i.id as item_id,i.gc_code,
    case when i.packed_parcels>0 then 0 else i.boxes end as boxes,
    case when i.packed_parcels=0 and i.boxes>0 then i.boxes else (i.expected-i.shared)::int end as expected,
    (i.registered-i.shared)::int as registered,(i.scanned-i.shared_scanned)::int as scanned,l.status
  from public.gc_erbil_receipt_lines i join public.cargo_loads l on l.id=i.load_id
  where l.status<>'closed' and i.delivered_at is null
)
select 'missing' as kind,id as load_id,load_code as code,origin,item_id,gc_code,null::text as tracking,
  expected,scanned as actual,null::integer as days
from lines where status='arrived' and scanned<expected
union all
select 'extra',id,load_code,origin,item_id,gc_code,null,boxes,registered,null
from lines where boxes>0 and registered>boxes
union all
select 'late_'||kind,case when kind='load' then id end,code,origin,null,null,null,null,null,-days_left
from public.gc_transit_board where days_left<0
union all
select case when p.id is null then 'waiting' else 'wrong_owner' end,l.id,l.load_code,a.origin,p.item_id,d.gc_code,a.tracking_number,
  a.expected_boxes,null,(now() at time zone 'Asia/Baghdad')::date-(a.created_at at time zone 'Asia/Baghdad')::date
from public.cargo_prealerts a join public.customer_directory d on d.id=a.directory_customer_id
left join public.cargo_parcels p on p.tracking_number=a.tracking_number
left join public.cargo_loads l on l.id=p.load_id
where a.status='waiting' and ((p.id is not null and p.directory_customer_id is distinct from a.directory_customer_id)
  or (p.id is null and a.created_at<=now()-interval '7 days'));
