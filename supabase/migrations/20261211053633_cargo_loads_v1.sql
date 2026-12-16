-- Loads (بار): the Dubai -> Erbil consignments that were tracked in the
-- "2026wshkani barekra" workbook sheet and the per-customer WhatsApp groups.
--
-- One cargo_load_items row is one workbook row: a customer's goods of one type
-- in one load (boxes, pieces, kg, $ per kg, $ total, driver, delivered), plus
-- the Dubai receipt photos and the Erbil arrival photos that used to be posted
-- in the customer's WhatsApp group.
--
-- Every table is reached only through the cargo-loads Edge Function, which runs
-- with the service role and decides which staff roles see prices and profit.
-- anon and authenticated get no access at all.

begin;

create or replace function private.cargo_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Default price list: what the customer pays per kg, and what the carrier
-- shipping-cost charges per kg, for each goods type.
create table if not exists public.cargo_rate_card (
  item_type text primary key
    check (item_type ~ '^[A-Z0-9][A-Z0-9 .&/+-]{0,39}$'),
  sell_usd_per_kg numeric(10,2) not null check (sell_usd_per_kg >= 0 and sell_usd_per_kg < 10000),
  carrier_usd_per_kg numeric(10,2) not null default 0 check (carrier_usd_per_kg >= 0 and carrier_usd_per_kg < 10000),
  sort_order integer not null default 100,
  is_active boolean not null default true,
  updated_by uuid references public.staff(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- A customer's own price for a goods type (for example 1.25 $/kg SHEIN for
-- wholesale customers instead of the 1.50 default).
create table if not exists public.cargo_customer_rates (
  directory_customer_id uuid not null references public.customer_directory(id) on delete cascade,
  item_type text not null
    check (item_type ~ '^[A-Z0-9][A-Z0-9 .&/+-]{0,39}$'),
  sell_usd_per_kg numeric(10,2) not null check (sell_usd_per_kg >= 0 and sell_usd_per_kg < 10000),
  updated_by uuid references public.staff(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (directory_customer_id, item_type)
);

create table if not exists public.cargo_loads (
  id uuid primary key default gen_random_uuid(),
  load_code text not null unique
    check (load_code ~ '^[0-9A-Za-z][0-9A-Za-z+()/ -]{0,39}$'),
  status text not null default 'receiving'
    check (status in ('receiving', 'shipped', 'arrived', 'closed')),
  fx_iqd_per_usd numeric(12,2) not null default 1680
    check (fx_iqd_per_usd > 0 and fx_iqd_per_usd < 100000),
  carrier_name text not null default 'DARGUL'
    check (length(btrim(carrier_name)) between 1 and 60),
  carrier_rates jsonb not null default '{}'::jsonb
    check (jsonb_typeof(carrier_rates) = 'object'),
  notes text check (notes is null or length(notes) <= 2000),
  opened_at timestamptz not null default now(),
  shipped_at timestamptz,
  arrived_at timestamptz,
  closed_at timestamptz,
  created_by uuid references public.staff(id) on delete set null,
  updated_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cargo_loads_status_opened_idx
  on public.cargo_loads (status, opened_at desc);

create table if not exists public.cargo_load_items (
  id uuid primary key default gen_random_uuid(),
  load_id uuid not null references public.cargo_loads(id) on delete cascade,
  directory_customer_id uuid references public.customer_directory(id) on delete set null,
  customer_label text not null
    check (length(btrim(customer_label)) between 1 and 120),
  gc_code text check (gc_code is null or gc_code ~ '^GC-[A-Z0-9-]{2,30}$'),
  -- A line belongs to a directory customer, or to a typed name (companies and
  -- walk-in senders that have no GC code), never to both spellings at once.
  customer_key text generated always as
    (coalesce(directory_customer_id::text, upper(btrim(customer_label)))) stored,
  item_type text not null
    check (item_type ~ '^[A-Z0-9][A-Z0-9 .&/+-]{0,39}$'),
  boxes integer not null default 0 check (boxes between 0 and 9999),
  pieces integer not null default 0 check (pieces between 0 and 99999),
  -- Weight noted in Dubai, if any. The billing weight is weight_kg, set when
  -- the goods are weighed together in Erbil.
  dubai_weight_kg numeric(10,2) check (dubai_weight_kg is null or (dubai_weight_kg >= 0 and dubai_weight_kg < 100000)),
  weight_kg numeric(10,2) check (weight_kg is null or (weight_kg >= 0 and weight_kg < 100000)),
  rate_usd_per_kg numeric(10,2) check (rate_usd_per_kg is null or (rate_usd_per_kg >= 0 and rate_usd_per_kg < 10000)),
  amount_usd numeric(14,2) generated always as
    (round(coalesce(weight_kg, 0) * coalesce(rate_usd_per_kg, 0), 2)) stored,
  dubai_received_dates date[] not null default '{}',
  dubai_photos jsonb not null default '[]'::jsonb
    check (jsonb_typeof(dubai_photos) = 'array' and jsonb_array_length(dubai_photos) <= 60),
  erbil_photos jsonb not null default '[]'::jsonb
    check (jsonb_typeof(erbil_photos) = 'array' and jsonb_array_length(erbil_photos) <= 60),
  erbil_arrived_at timestamptz,
  delivery_driver text check (delivery_driver is null or length(delivery_driver) <= 80),
  delivered_at timestamptz,
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'partial', 'paid')),
  notes text check (notes is null or length(notes) <= 1000),
  created_by uuid references public.staff(id) on delete set null,
  updated_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cargo_load_items_one_line_per_customer_type unique (load_id, customer_key, item_type)
);

create index if not exists cargo_load_items_load_idx
  on public.cargo_load_items (load_id, item_type);

create index if not exists cargo_load_items_customer_idx
  on public.cargo_load_items (directory_customer_id, created_at desc)
  where directory_customer_id is not null;

drop trigger if exists cargo_loads_touch on public.cargo_loads;
create trigger cargo_loads_touch before update on public.cargo_loads
  for each row execute function private.cargo_touch_updated_at();
drop trigger if exists cargo_load_items_touch on public.cargo_load_items;
create trigger cargo_load_items_touch before update on public.cargo_load_items
  for each row execute function private.cargo_touch_updated_at();
drop trigger if exists cargo_rate_card_touch on public.cargo_rate_card;
create trigger cargo_rate_card_touch before update on public.cargo_rate_card
  for each row execute function private.cargo_touch_updated_at();
drop trigger if exists cargo_customer_rates_touch on public.cargo_customer_rates;
create trigger cargo_customer_rates_touch before update on public.cargo_customer_rates
  for each row execute function private.cargo_touch_updated_at();

-- Totals per load for the loads list. The Edge Function adds money columns
-- only for the roles allowed to see them.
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
  count(*) filter (where i.payment_status = 'paid')::integer as paid_lines
from public.cargo_load_items i
group by i.load_id;

-- Dubai receipt: add a customer's goods to the open load. Repeated receipts for
-- the same customer and type in the same load add up on one line, like the
-- "26.11.2026, 27.11.2026" dates in the workbook.
create or replace function public.cargo_receive_line(
  p_load_id uuid,
  p_customer_id uuid,
  p_gc_code text,
  p_label text,
  p_item_type text,
  p_boxes integer,
  p_pieces integer,
  p_dubai_weight_kg numeric,
  p_received_on date,
  p_photos jsonb,
  p_rate_usd_per_kg numeric,
  p_actor uuid
)
returns setof public.cargo_load_items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
begin
  select l.status into v_status from public.cargo_loads l where l.id = p_load_id for update;
  if v_status is null then
    raise exception 'cargo_load_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'receiving' then
    raise exception 'cargo_load_not_receiving' using errcode = 'P0001';
  end if;

  return query
  insert into public.cargo_load_items as i (
    load_id, directory_customer_id, gc_code, customer_label, item_type, boxes, pieces,
    dubai_weight_kg, rate_usd_per_kg, dubai_received_dates, dubai_photos, created_by, updated_by
  ) values (
    p_load_id, p_customer_id, p_gc_code, btrim(p_label), p_item_type, coalesce(p_boxes, 0), coalesce(p_pieces, 0),
    p_dubai_weight_kg, p_rate_usd_per_kg,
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
    rate_usd_per_kg = coalesce(i.rate_usd_per_kg, excluded.rate_usd_per_kg),
    dubai_received_dates = (
      select coalesce(array_agg(distinct d order by d), '{}'::date[])
      from unnest(i.dubai_received_dates || excluded.dubai_received_dates) as d
    ),
    dubai_photos = i.dubai_photos || excluded.dubai_photos,
    updated_by = excluded.updated_by
  returning i.*;
end;
$$;

-- Erbil arrival: the customer's goods are photographed and weighed together.
-- The first arrival in a load moves the load to "arrived".
create or replace function public.cargo_erbil_arrival(
  p_item_id uuid,
  p_weight_kg numeric,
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
    erbil_photos = i.erbil_photos || coalesce(p_photos, '[]'::jsonb),
    erbil_arrived_at = coalesce(i.erbil_arrived_at, now()),
    updated_by = p_actor
  where i.id = p_item_id
  returning i.*;
end;
$$;

alter table public.cargo_rate_card enable row level security;
alter table public.cargo_customer_rates enable row level security;
alter table public.cargo_loads enable row level security;
alter table public.cargo_load_items enable row level security;

revoke all on public.cargo_rate_card, public.cargo_customer_rates, public.cargo_loads,
  public.cargo_load_items, public.cargo_load_totals from anon, authenticated;
grant all on public.cargo_rate_card, public.cargo_customer_rates, public.cargo_loads,
  public.cargo_load_items to service_role;
grant select on public.cargo_load_totals to service_role;

revoke all on function public.cargo_receive_line(uuid, uuid, text, text, text, integer, integer, numeric, date, jsonb, numeric, uuid) from public, anon, authenticated;
revoke all on function public.cargo_erbil_arrival(uuid, numeric, jsonb, uuid) from public, anon, authenticated;
revoke all on function private.cargo_touch_updated_at() from public, anon, authenticated;
grant execute on function public.cargo_receive_line(uuid, uuid, text, text, text, integer, integer, numeric, date, jsonb, numeric, uuid) to service_role;
grant execute on function public.cargo_erbil_arrival(uuid, numeric, jsonb, uuid) to service_role;

-- Starting prices, taken from the latest loads in the workbook: the most used
-- customer price per kg and the latest shipping-cost price per kg for each type.
insert into public.cargo_rate_card (item_type, sell_usd_per_kg, carrier_usd_per_kg, sort_order) values
  ('SHEIN', 1.50, 1.25, 10),
  ('E.L.C', 3.75, 3.00, 20),
  ('C.O.S', 4.00, 3.00, 30),
  ('IHERB', 10.00, 8.00, 40),
  ('CAR PART', 4.00, 3.00, 50),
  ('CAR PART GAWRA', 4.00, 3.50, 60)
on conflict (item_type) do nothing;

comment on table public.cargo_loads is 'Loads (بار) from Dubai to Erbil. Reached only through the cargo-loads Edge Function.';
comment on table public.cargo_load_items is 'One customer''s goods of one type in one load, with Dubai and Erbil photos. One workbook row.';
comment on table public.cargo_rate_card is 'Default customer price and carrier cost per kg for each goods type.';
comment on table public.cargo_customer_rates is 'A customer''s own price per kg for a goods type.';

commit;
