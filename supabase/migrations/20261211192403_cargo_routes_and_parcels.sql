-- Loads by route: land, air and sea.
--
--   Dubai -> Erbil : land, air
--   China -> Erbil : air, sea
--   USA   -> Erbil : air
--
-- Every existing load is a Dubai land load, so the new columns default to
-- dubai / land and nothing changes for them. Sea loads are billed per CBM
-- (cubic metre), every other route per kg: rate_usd_per_kg on a line is the
-- price per billing unit, and amount_usd follows the line's unit.
--
-- cargo_parcels keeps every scanned carrier tracking number (J&T, Aramex, ...)
-- so one parcel can never be received twice, and so staff can find which
-- customer and load a parcel went into.

begin;

-- Loads ---------------------------------------------------------------------
alter table public.cargo_loads
  add column if not exists origin text not null default 'dubai',
  add column if not exists mode text not null default 'land',
  add column if not exists billing_unit text not null default 'kg';

alter table public.cargo_loads
  drop constraint if exists cargo_loads_origin_check,
  drop constraint if exists cargo_loads_mode_check,
  drop constraint if exists cargo_loads_billing_unit_check,
  drop constraint if exists cargo_loads_route_check;
alter table public.cargo_loads
  add constraint cargo_loads_origin_check check (origin in ('dubai', 'china', 'usa')),
  add constraint cargo_loads_mode_check check (mode in ('land', 'air', 'sea')),
  add constraint cargo_loads_billing_unit_check check (billing_unit in ('kg', 'cbm')),
  add constraint cargo_loads_route_check check (
    (origin = 'dubai' and mode in ('land', 'air'))
    or (origin = 'china' and mode in ('air', 'sea'))
    or (origin = 'usa' and mode = 'air')
  );

create index if not exists cargo_loads_route_opened_idx
  on public.cargo_loads (origin, mode, opened_at desc);

-- Price lists per route -----------------------------------------------------
alter table public.cargo_rate_card
  add column if not exists origin text not null default 'dubai',
  add column if not exists mode text not null default 'land';
alter table public.cargo_rate_card
  drop constraint if exists cargo_rate_card_route_check;
alter table public.cargo_rate_card
  add constraint cargo_rate_card_route_check check (
    (origin = 'dubai' and mode in ('land', 'air'))
    or (origin = 'china' and mode in ('air', 'sea'))
    or (origin = 'usa' and mode = 'air')
  );
alter table public.cargo_rate_card drop constraint if exists cargo_rate_card_pkey;
alter table public.cargo_rate_card add constraint cargo_rate_card_pkey primary key (origin, mode, item_type);

alter table public.cargo_customer_rates
  add column if not exists origin text not null default 'dubai',
  add column if not exists mode text not null default 'land';
alter table public.cargo_customer_rates
  drop constraint if exists cargo_customer_rates_route_check;
alter table public.cargo_customer_rates
  add constraint cargo_customer_rates_route_check check (
    (origin = 'dubai' and mode in ('land', 'air'))
    or (origin = 'china' and mode in ('air', 'sea'))
    or (origin = 'usa' and mode = 'air')
  );
alter table public.cargo_customer_rates drop constraint if exists cargo_customer_rates_pkey;
alter table public.cargo_customer_rates
  add constraint cargo_customer_rates_pkey primary key (directory_customer_id, origin, mode, item_type);

-- Lines: kg or CBM ------------------------------------------------------------
alter table public.cargo_load_items
  add column if not exists billing_unit text not null default 'kg',
  add column if not exists cbm numeric(10,3);
alter table public.cargo_load_items
  drop constraint if exists cargo_load_items_billing_unit_check,
  drop constraint if exists cargo_load_items_cbm_check;
alter table public.cargo_load_items
  add constraint cargo_load_items_billing_unit_check check (billing_unit in ('kg', 'cbm')),
  add constraint cargo_load_items_cbm_check check (cbm is null or (cbm >= 0 and cbm < 100000));

alter table public.cargo_load_items
  alter column amount_usd set expression as (
    round(
      case when billing_unit = 'cbm' then coalesce(cbm, 0) else coalesce(weight_kg, 0) end
      * coalesce(rate_usd_per_kg, 0),
      2
    )
  );

comment on column public.cargo_load_items.rate_usd_per_kg is
  'Customer price in USD per billing unit: per kg, or per CBM when billing_unit is cbm.';
comment on column public.cargo_load_items.dubai_weight_kg is
  'Weight noted where the goods were received (Dubai, China or USA).';
comment on column public.cargo_load_items.dubai_photos is
  'Photos taken where the goods were received (Dubai, China or USA).';

create or replace view public.cargo_load_totals
with (security_invoker = true)
as
select
  i.load_id,
  count(*)::integer as lines,
  count(distinct i.customer_key)::integer as customers,
  coalesce(sum(i.boxes), 0)::integer as boxes,
  coalesce(sum(i.pieces), 0)::integer as pieces,
  coalesce(sum(i.dubai_weight_kg), 0)::numeric(14,2) as dubai_weight_kg,
  coalesce(sum(i.weight_kg), 0)::numeric(14,2) as weight_kg,
  coalesce(sum(i.amount_usd), 0)::numeric(14,2) as amount_usd,
  count(*) filter (where i.erbil_arrived_at is not null)::integer as arrived_lines,
  count(*) filter (where i.delivered_at is not null)::integer as delivered_lines,
  count(*) filter (where i.payment_status = 'paid')::integer as paid_lines,
  coalesce(sum(i.cbm), 0)::numeric(14,3) as cbm
from public.cargo_load_items i
group by i.load_id;

-- Scanned parcels -------------------------------------------------------------
create table if not exists public.cargo_parcels (
  id uuid primary key default gen_random_uuid(),
  tracking_number text not null
    check (tracking_number ~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$'),
  carrier text check (carrier is null or length(btrim(carrier)) between 1 and 40),
  load_id uuid not null references public.cargo_loads(id) on delete cascade,
  item_id uuid not null references public.cargo_load_items(id) on delete cascade,
  directory_customer_id uuid references public.customer_directory(id) on delete set null,
  gc_code text check (gc_code is null or gc_code ~ '^GC-[A-Z0-9-]{2,30}$'),
  received_on date not null default current_date,
  photo_path text check (photo_path is null or length(photo_path) <= 300),
  read_method text not null default 'manual'
    check (read_method in ('barcode', 'ocr', 'manual')),
  created_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint cargo_parcels_tracking_unique unique (tracking_number)
);

create index if not exists cargo_parcels_item_idx on public.cargo_parcels (item_id);
create index if not exists cargo_parcels_load_idx on public.cargo_parcels (load_id, created_at desc);
create index if not exists cargo_parcels_customer_idx
  on public.cargo_parcels (directory_customer_id, created_at desc)
  where directory_customer_id is not null;

alter table public.cargo_parcels enable row level security;
revoke all on public.cargo_parcels from anon, authenticated;
grant all on public.cargo_parcels to service_role;

comment on table public.cargo_parcels is
  'Carrier tracking numbers scanned when goods are received into a load. One parcel is received once.';

-- Receive at origin, v2: kg or CBM, and an optional scanned parcel. The line
-- and the parcel are written together; a parcel that was already received
-- rolls the whole receipt back.
create or replace function public.cargo_receive_line_v2(
  p_load_id uuid,
  p_customer_id uuid,
  p_gc_code text,
  p_label text,
  p_item_type text,
  p_boxes integer,
  p_pieces integer,
  p_dubai_weight_kg numeric,
  p_cbm numeric,
  p_received_on date,
  p_photos jsonb,
  p_rate_usd_per_kg numeric,
  p_actor uuid,
  p_tracking text,
  p_carrier text,
  p_read_method text
)
returns setof public.cargo_load_items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_unit text;
  v_item public.cargo_load_items;
begin
  select l.status, l.billing_unit into v_status, v_unit
  from public.cargo_loads l where l.id = p_load_id for update;
  if v_status is null then
    raise exception 'cargo_load_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'receiving' then
    raise exception 'cargo_load_not_receiving' using errcode = 'P0001';
  end if;
  if p_tracking is not null and exists (
    select 1 from public.cargo_parcels p where p.tracking_number = p_tracking
  ) then
    raise exception 'cargo_parcel_duplicate' using errcode = 'P0001';
  end if;

  insert into public.cargo_load_items as i (
    load_id, directory_customer_id, gc_code, customer_label, item_type, boxes, pieces,
    dubai_weight_kg, cbm, billing_unit, rate_usd_per_kg, dubai_received_dates, dubai_photos,
    created_by, updated_by
  ) values (
    p_load_id, p_customer_id, p_gc_code, btrim(p_label), p_item_type, coalesce(p_boxes, 0), coalesce(p_pieces, 0),
    p_dubai_weight_kg, p_cbm, v_unit, p_rate_usd_per_kg,
    case when p_received_on is null then '{}'::date[] else array[p_received_on] end,
    coalesce(p_photos, '[]'::jsonb), p_actor, p_actor
  )
  on conflict (load_id, customer_key, item_type) do update set
    gc_code = coalesce(excluded.gc_code, i.gc_code),
    boxes = i.boxes + excluded.boxes,
    pieces = i.pieces + excluded.pieces,
    dubai_weight_kg = case
      when excluded.dubai_weight_kg is null then i.dubai_weight_kg
      else coalesce(i.dubai_weight_kg, 0) + excluded.dubai_weight_kg
    end,
    cbm = case
      when excluded.cbm is null then i.cbm
      else coalesce(i.cbm, 0) + excluded.cbm
    end,
    rate_usd_per_kg = coalesce(i.rate_usd_per_kg, excluded.rate_usd_per_kg),
    dubai_received_dates = (
      select coalesce(array_agg(distinct d order by d), '{}'::date[])
      from unnest(i.dubai_received_dates || excluded.dubai_received_dates) as d
    ),
    dubai_photos = i.dubai_photos || excluded.dubai_photos,
    updated_by = excluded.updated_by
  returning i.* into v_item;

  if p_tracking is not null then
    begin
      insert into public.cargo_parcels (
        tracking_number, carrier, load_id, item_id, directory_customer_id, gc_code,
        received_on, photo_path, read_method, created_by
      ) values (
        p_tracking, nullif(btrim(coalesce(p_carrier, '')), ''), p_load_id, v_item.id, p_customer_id, p_gc_code,
        coalesce(p_received_on, current_date),
        case when jsonb_typeof(p_photos) = 'array' and jsonb_array_length(p_photos) > 0
          then left(coalesce(p_photos -> 0 ->> 'path', p_photos ->> 0), 300) else null end,
        coalesce(p_read_method, 'manual'), p_actor
      );
    exception when unique_violation then
      raise exception 'cargo_parcel_duplicate' using errcode = 'P0001';
    end;
  end if;

  return next v_item;
end;
$$;

-- Arrival in Erbil, v2: also takes the CBM measured in Erbil for sea loads.
create or replace function public.cargo_erbil_arrival_v2(
  p_item_id uuid,
  p_weight_kg numeric,
  p_cbm numeric,
  p_photos jsonb,
  p_actor uuid
)
returns setof public.cargo_load_items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_load_id uuid;
  v_status text;
begin
  select i.load_id, l.status into v_load_id, v_status
  from public.cargo_load_items i
  join public.cargo_loads l on l.id = i.load_id
  where i.id = p_item_id
  for update of i, l;
  if v_load_id is null then
    raise exception 'cargo_item_not_found' using errcode = 'P0002';
  end if;
  if v_status = 'closed' then
    raise exception 'cargo_load_closed' using errcode = 'P0001';
  end if;
  if v_status in ('receiving', 'shipped') then
    update public.cargo_loads
      set status = 'arrived',
          shipped_at = coalesce(shipped_at, now()),
          arrived_at = coalesce(arrived_at, now()),
          updated_by = p_actor
      where id = v_load_id;
  end if;

  return query
  update public.cargo_load_items as i set
    weight_kg = coalesce(p_weight_kg, i.weight_kg),
    cbm = coalesce(p_cbm, i.cbm),
    erbil_photos = i.erbil_photos || coalesce(p_photos, '[]'::jsonb),
    erbil_arrived_at = coalesce(i.erbil_arrived_at, now()),
    updated_by = p_actor
  where i.id = p_item_id
  returning i.*;
end;
$$;

revoke all on function public.cargo_receive_line_v2(uuid, uuid, text, text, text, integer, integer, numeric, numeric, date, jsonb, numeric, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.cargo_erbil_arrival_v2(uuid, numeric, numeric, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.cargo_receive_line_v2(uuid, uuid, text, text, text, integer, integer, numeric, numeric, date, jsonb, numeric, uuid, text, text, text) to service_role;
grant execute on function public.cargo_erbil_arrival_v2(uuid, numeric, numeric, jsonb, uuid) to service_role;

comment on table public.cargo_loads is
  'Loads (بار) to Erbil by route: Dubai land/air, China air/sea, USA air. Reached only through the cargo-loads Edge Function.';
comment on table public.cargo_rate_card is
  'Default customer price and carrier cost per billing unit (kg, or CBM for sea) for each route and goods type.';
comment on table public.cargo_customer_rates is
  'A customer''s own price per billing unit for a route and goods type.';

commit;
