-- Parcel pre-alerts.
--
-- A customer (or staff on their behalf) registers the courier tracking numbers
-- of parcels on their way to our warehouse: SHEIN, Amazon, J&T ... When a
-- parcel is scanned at the origin, the Staff Console finds its owner from the
-- barcode alone, even when the GC code on the label is missing or unreadable,
-- and the pre-alert turns "received" by itself.
--
--   waiting    registered, not received yet
--   received   a carrier parcel with this number was received for the same
--              customer (parcel, line and load are kept)
--   cancelled  withdrawn by the customer or staff while waiting
--
-- A tracking number belongs to one customer at a time: a second customer gets
-- "taken" and never learns whose it is. A parcel received for another customer
-- leaves the pre-alert waiting, so staff can see and settle the conflict.
--
-- Service-role only, like every cargo table: customers reach it through the
-- customer-self function, staff through cargo-loads.

begin;

create table if not exists public.cargo_prealerts (
  id uuid primary key default gen_random_uuid(),
  directory_customer_id uuid not null references public.customer_directory(id) on delete cascade,
  tracking_number text not null,
  origin text not null default 'dubai',
  description text,
  expected_boxes integer,
  status text not null default 'waiting',
  parcel_id uuid references public.cargo_parcels(id) on delete set null,
  load_id uuid references public.cargo_loads(id) on delete set null,
  item_id uuid references public.cargo_load_items(id) on delete set null,
  received_at timestamptz,
  cancelled_at timestamptz,
  created_by_user uuid references auth.users(id) on delete set null,
  created_by_staff uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Same shape as cargo_parcels.tracking_number; our own sticker codes (GC-…, GCN-…) are not courier numbers.
  constraint cargo_prealerts_tracking_check check (tracking_number ~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$' and tracking_number !~ '^GCN?-'),
  constraint cargo_prealerts_origin_check check (origin in ('dubai', 'china', 'usa')),
  constraint cargo_prealerts_description_check check (description is null or char_length(description) between 1 and 200),
  constraint cargo_prealerts_boxes_check check (expected_boxes is null or expected_boxes between 1 and 9999),
  constraint cargo_prealerts_status_check check (status in ('waiting', 'received', 'cancelled')),
  constraint cargo_prealerts_state_check check (
    (status = 'waiting' and received_at is null and cancelled_at is null)
    or (status = 'received' and received_at is not null and cancelled_at is null)
    or (status = 'cancelled' and received_at is null and cancelled_at is not null)
  )
);

-- One open (waiting or received) pre-alert per tracking number.
create unique index if not exists cargo_prealerts_tracking_open_uq
  on public.cargo_prealerts (tracking_number) where status <> 'cancelled';
create index if not exists cargo_prealerts_customer_idx
  on public.cargo_prealerts (directory_customer_id, created_at desc);
create index if not exists cargo_prealerts_waiting_idx
  on public.cargo_prealerts (origin, created_at desc) where status = 'waiting';
create index if not exists cargo_prealerts_parcel_idx on public.cargo_prealerts (parcel_id) where parcel_id is not null;
create index if not exists cargo_prealerts_load_idx on public.cargo_prealerts (load_id) where load_id is not null;
create index if not exists cargo_prealerts_item_idx on public.cargo_prealerts (item_id) where item_id is not null;
create index if not exists cargo_prealerts_user_idx on public.cargo_prealerts (created_by_user) where created_by_user is not null;
create index if not exists cargo_prealerts_staff_idx on public.cargo_prealerts (created_by_staff) where created_by_staff is not null;

alter table public.cargo_prealerts enable row level security;
revoke all on public.cargo_prealerts from anon, authenticated;
grant all on public.cargo_prealerts to service_role;

drop trigger if exists cargo_prealerts_touch on public.cargo_prealerts;
create trigger cargo_prealerts_touch before update on public.cargo_prealerts
  for each row execute function private.cargo_touch_updated_at();

-- Receiving a carrier parcel settles the customer's waiting pre-alert for that
-- number; deleting the parcel (or its line, or its load) makes it wait again.
create or replace function private.cargo_prealert_on_parcel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.kind = 'carrier' and new.directory_customer_id is not null then
      update public.cargo_prealerts a
         set status = 'received', received_at = new.created_at,
             parcel_id = new.id, load_id = new.load_id, item_id = new.item_id
       where a.tracking_number = new.tracking_number
         and a.status = 'waiting'
         and a.directory_customer_id = new.directory_customer_id;
    end if;
    return null;
  end if;
  if old.kind = 'carrier' then
    update public.cargo_prealerts a
       set status = 'waiting', received_at = null, parcel_id = null, load_id = null, item_id = null
     where a.tracking_number = old.tracking_number
       and a.status = 'received';
  end if;
  return null;
end;
$$;
revoke all on function private.cargo_prealert_on_parcel() from public, anon, authenticated;

drop trigger if exists cargo_parcels_prealerts on public.cargo_parcels;
create trigger cargo_parcels_prealerts after insert or delete on public.cargo_parcels
  for each row execute function private.cargo_prealert_on_parcel();

-- Register up to 50 tracking numbers for one customer. One row per distinct
-- number, with what happened to it:
--   added     a new waiting pre-alert
--   exists    this customer already registered it (prealert_id is theirs)
--   received  already received for this customer: recorded as received
--   taken     registered by, or received for, someone else (nothing is revealed)
--   invalid   not a courier tracking number
create or replace function public.cargo_prealert_add(
  p_customer_id uuid,
  p_origin text,
  p_trackings text[],
  p_description text,
  p_expected_boxes integer,
  p_user_id uuid,
  p_staff_id uuid
)
returns table (tracking_number text, result text, prealert_id uuid)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_list text[];
  v_t text;
  v_open public.cargo_prealerts;
  v_parcel public.cargo_parcels;
  v_waiting integer;
  v_id uuid;
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
begin
  if p_origin is null or p_origin not in ('dubai', 'china', 'usa') then
    raise exception 'cargo_prealert_origin' using errcode = 'P0001';
  end if;
  if p_customer_id is null or not exists (
    select 1 from public.customer_directory c where c.id = p_customer_id and c.is_active
  ) then
    raise exception 'cargo_prealert_customer' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}'::text[]) into v_list
    from unnest(coalesce(p_trackings, '{}'::text[])) as x
   where x is not null and x <> '';
  if cardinality(v_list) = 0 or cardinality(v_list) > 50 then
    raise exception 'cargo_prealert_count' using errcode = 'P0001';
  end if;

  -- One customer's additions run one at a time, so the limit holds.
  perform pg_advisory_xact_lock(hashtextextended('cargo_prealert_customer:' || p_customer_id::text, 0));
  select count(*) into v_waiting from public.cargo_prealerts a
   where a.directory_customer_id = p_customer_id and a.status = 'waiting';
  if v_waiting + cardinality(v_list) > 300 then
    raise exception 'cargo_prealert_limit' using errcode = 'P0001';
  end if;

  foreach v_t in array v_list loop
    tracking_number := v_t;
    prealert_id := null;
    if v_t !~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$' or v_t ~ '^GCN?-' then
      result := 'invalid';
      return next;
      continue;
    end if;
    -- Two customers adding the same number at once: the second waits and sees "taken".
    perform pg_advisory_xact_lock(hashtextextended('cargo_prealert_tracking:' || v_t, 0));

    select * into v_open from public.cargo_prealerts a
     where a.tracking_number = v_t and a.status <> 'cancelled' limit 1;
    if found then
      if v_open.directory_customer_id = p_customer_id then
        result := 'exists';
        prealert_id := v_open.id;
      else
        result := 'taken';
      end if;
      return next;
      continue;
    end if;

    select * into v_parcel from public.cargo_parcels p where p.tracking_number = v_t limit 1;
    if found then
      if v_parcel.kind = 'carrier' and v_parcel.directory_customer_id = p_customer_id then
        insert into public.cargo_prealerts (
          directory_customer_id, tracking_number, origin, description, expected_boxes,
          status, parcel_id, load_id, item_id, received_at, created_by_user, created_by_staff
        ) values (
          p_customer_id, v_t, p_origin, v_desc, p_expected_boxes,
          'received', v_parcel.id, v_parcel.load_id, v_parcel.item_id, v_parcel.created_at, p_user_id, p_staff_id
        ) returning id into v_id;
        result := 'received';
        prealert_id := v_id;
      else
        result := 'taken';
      end if;
      return next;
      continue;
    end if;

    insert into public.cargo_prealerts (
      directory_customer_id, tracking_number, origin, description, expected_boxes, created_by_user, created_by_staff
    ) values (
      p_customer_id, v_t, p_origin, v_desc, p_expected_boxes, p_user_id, p_staff_id
    ) returning id into v_id;
    result := 'added';
    prealert_id := v_id;
    return next;
  end loop;
end;
$$;
revoke all on function public.cargo_prealert_add(uuid, text, text[], text, integer, uuid, uuid) from public, anon, authenticated;
grant execute on function public.cargo_prealert_add(uuid, text, text[], text, integer, uuid, uuid) to service_role;

commit;
