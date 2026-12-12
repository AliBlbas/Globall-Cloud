-- Cargo, from Erbil to the customer's hands and the money:
--   * Erbil check-in per carton: scanning a sticker or courier label in Erbil
--     marks that carton as arrived; the first scan of a shipped load marks the
--     load arrived. Lines and loads show n of N cartons and which are missing.
--   * Delivery by scan: the driver scans a carton, sees the customer's goods
--     that are ready, photographs the hand-over and confirms; the lines and
--     their cartons are marked delivered, with the photo as proof.
--   * Payments: money received from a customer for cargo. Each line's payment
--     status follows the customer's payments, oldest load first. A cash
--     payment is also written to the Erbil cash book; a voided payment is
--     reversed there, never deleted.
-- Every table stays service-role only: the cargo-loads Edge Function checks
-- the staff role, and customer-self returns a customer's own rows.

begin;

-- ---------- cartons: Erbil check-in and delivery ----------
alter table public.cargo_parcels
  add column if not exists erbil_scanned_at timestamptz,
  add column if not exists erbil_scanned_by uuid references public.staff(id) on delete set null,
  add column if not exists delivered_at timestamptz,
  add column if not exists delivered_by uuid references public.staff(id) on delete set null;

create index if not exists cargo_parcels_erbil_scanned_by_idx on public.cargo_parcels (erbil_scanned_by) where erbil_scanned_by is not null;
create index if not exists cargo_parcels_delivered_by_idx on public.cargo_parcels (delivered_by) where delivered_by is not null;

alter table public.cargo_load_items
  add column if not exists delivery_photos jsonb not null default '[]'::jsonb,
  add column if not exists delivery_receiver text,
  add column if not exists delivered_by uuid references public.staff(id) on delete set null;

alter table public.cargo_load_items
  drop constraint if exists cargo_load_items_delivery_photos_check,
  drop constraint if exists cargo_load_items_delivery_receiver_check;
alter table public.cargo_load_items
  add constraint cargo_load_items_delivery_photos_check
    check (jsonb_typeof(delivery_photos) = 'array' and jsonb_array_length(delivery_photos) <= 60),
  add constraint cargo_load_items_delivery_receiver_check
    check (delivery_receiver is null or char_length(delivery_receiver) between 1 and 120);

create index if not exists cargo_load_items_delivered_by_idx on public.cargo_load_items (delivered_by) where delivered_by is not null;

comment on column public.cargo_parcels.erbil_scanned_at is 'When this carton was scanned in at the Erbil warehouse.';
comment on column public.cargo_parcels.delivered_at is 'When this carton was handed to the customer.';
comment on column public.cargo_load_items.delivery_photos is 'Proof-of-delivery photos (Storage paths in warehouse-receipts).';

-- Scan one carton in at Erbil. A load that is still receiving at the origin is
-- refused; a shipped load becomes arrived on its first scan. Scanning a carton
-- twice is harmless and reports when it was first scanned.
create or replace function public.cargo_erbil_scan_v1(p_tracking text, p_actor uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_parcel public.cargo_parcels;
  v_status text;
  v_first boolean := false;
  v_load_arrived boolean := false;
begin
  select * into v_parcel from public.cargo_parcels where tracking_number = p_tracking for update;
  if v_parcel.id is null then
    raise exception 'cargo_parcel_not_found' using errcode = 'P0002';
  end if;
  select status into v_status from public.cargo_loads where id = v_parcel.load_id for update;
  if v_status = 'receiving' then
    raise exception 'cargo_load_not_shipped' using errcode = 'P0001';
  end if;
  if v_status = 'closed' then
    raise exception 'cargo_load_closed' using errcode = 'P0001';
  end if;
  if v_parcel.erbil_scanned_at is null then
    update public.cargo_parcels
      set erbil_scanned_at = now(), erbil_scanned_by = p_actor
      where id = v_parcel.id
      returning * into v_parcel;
    v_first := true;
  end if;
  if v_status = 'shipped' then
    update public.cargo_loads
      set status = 'arrived', arrived_at = coalesce(arrived_at, now()), updated_by = p_actor
      where id = v_parcel.load_id;
    v_load_arrived := true;
  end if;
  return jsonb_build_object(
    'parcel_id', v_parcel.id, 'tracking_number', v_parcel.tracking_number, 'kind', v_parcel.kind,
    'carton_no', v_parcel.carton_no, 'carton_total', v_parcel.carton_total,
    'load_id', v_parcel.load_id, 'item_id', v_parcel.item_id,
    'erbil_scanned_at', v_parcel.erbil_scanned_at, 'first_scan', v_first, 'load_arrived', v_load_arrived
  );
end;
$$;

-- Hand goods to the customer: lines of one customer that reached Erbil.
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

-- ---------- payments ----------
create table if not exists public.cargo_payments (
  id uuid primary key default gen_random_uuid(),
  customer_key text not null check (char_length(customer_key) between 1 and 160),
  directory_customer_id uuid references public.customer_directory(id) on delete set null,
  gc_code text check (gc_code is null or gc_code ~ '^GC-[A-Z0-9-]{2,30}$'),
  customer_label text not null check (char_length(btrim(customer_label)) between 1 and 120),
  load_id uuid references public.cargo_loads(id) on delete set null,
  currency text not null check (currency in ('USD', 'IQD')),
  amount numeric(14, 2) not null check (amount > 0 and amount < 1000000000),
  fx_iqd_per_usd numeric(10, 2) check (fx_iqd_per_usd is null or (fx_iqd_per_usd > 0 and fx_iqd_per_usd < 100000)),
  amount_usd numeric(12, 2) not null check (amount_usd > 0),
  method text not null default 'cash' check (method in ('cash', 'transfer', 'card', 'other')),
  note text check (note is null or char_length(note) <= 500),
  received_on date not null default current_date,
  cash_source_ref text unique,
  created_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references public.staff(id) on delete set null,
  void_reason text check (void_reason is null or char_length(void_reason) between 1 and 300),
  constraint cargo_payments_iqd_needs_rate check (currency = 'USD' or fx_iqd_per_usd is not null),
  constraint cargo_payments_void_complete check ((voided_at is null) = (void_reason is null))
);
create index if not exists cargo_payments_customer_idx on public.cargo_payments (customer_key, received_on);
create index if not exists cargo_payments_directory_idx on public.cargo_payments (directory_customer_id) where directory_customer_id is not null;
create index if not exists cargo_payments_load_idx on public.cargo_payments (load_id) where load_id is not null;
create index if not exists cargo_payments_created_by_idx on public.cargo_payments (created_by) where created_by is not null;
create index if not exists cargo_payments_voided_by_idx on public.cargo_payments (voided_by) where voided_by is not null;

alter table public.cargo_payments enable row level security;
revoke all on public.cargo_payments from public, anon, authenticated;
grant select, insert, update on public.cargo_payments to service_role;

comment on table public.cargo_payments is
  'Money received from a customer for cargo. Voided payments stay for the audit trail.';

-- A customer's lines take their payments oldest load first: paid, partial,
-- then unpaid. Customers who never paid through here keep the status staff set.
create or replace function public.cargo_recompute_payments(p_customer_key text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_left numeric;
  v_status text;
  r record;
begin
  if p_customer_key is null or not exists (select 1 from public.cargo_payments where customer_key = p_customer_key) then
    return;
  end if;
  select coalesce(sum(amount_usd), 0) into v_left
    from public.cargo_payments where customer_key = p_customer_key and voided_at is null;
  for r in
    select i.id, coalesce(i.amount_usd, 0) as amount, i.payment_status
    from public.cargo_load_items i join public.cargo_loads l on l.id = i.load_id
    where i.customer_key = p_customer_key
    order by l.opened_at, i.created_at, i.id
    for update of i
  loop
    if r.amount <= 0 then
      v_status := 'unpaid';
    elsif v_left >= r.amount then
      v_status := 'paid';
      v_left := v_left - r.amount;
    elsif v_left > 0 then
      v_status := 'partial';
      v_left := 0;
    else
      v_status := 'unpaid';
    end if;
    if v_status is distinct from r.payment_status then
      update public.cargo_load_items set payment_status = v_status where id = r.id;
    end if;
  end loop;
end;
$$;

-- Weighing or pricing a line later changes what is owed: follow it.
create or replace function private.cargo_items_follow_payments()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.cargo_recompute_payments(old.customer_key);
    return old;
  end if;
  perform public.cargo_recompute_payments(new.customer_key);
  if tg_op = 'UPDATE' and old.customer_key is distinct from new.customer_key then
    perform public.cargo_recompute_payments(old.customer_key);
  end if;
  return new;
end;
$$;
drop trigger if exists cargo_items_follow_payments on public.cargo_load_items;
create trigger cargo_items_follow_payments
  after insert or delete or update of weight_kg, cbm, rate_usd_per_kg, billing_unit, directory_customer_id, customer_label
  on public.cargo_load_items
  for each row execute function private.cargo_items_follow_payments();

-- Record a payment; a cash payment also enters the Erbil cash book.
create or replace function public.cargo_record_payment_v1(
  p_customer_key text, p_directory_customer_id uuid, p_gc_code text, p_customer_label text, p_load_id uuid,
  p_currency text, p_amount numeric, p_fx numeric, p_method text, p_note text, p_received_on date, p_actor uuid
)
returns public.cargo_payments
language plpgsql
set search_path = ''
as $$
declare
  v_payment public.cargo_payments;
  v_usd numeric;
  v_ref text;
begin
  if p_currency = 'IQD' then
    if p_fx is null or p_fx <= 0 then raise exception 'cargo_payment_rate_required' using errcode = 'P0001'; end if;
    v_usd := round(p_amount / p_fx, 2);
  else
    v_usd := round(p_amount, 2);
  end if;
  if v_usd <= 0 then raise exception 'cargo_payment_too_small' using errcode = 'P0001'; end if;
  insert into public.cargo_payments (
    customer_key, directory_customer_id, gc_code, customer_label, load_id, currency, amount,
    fx_iqd_per_usd, amount_usd, method, note, received_on, created_by
  ) values (
    p_customer_key, p_directory_customer_id, p_gc_code, btrim(p_customer_label), p_load_id, p_currency, round(p_amount, 2),
    case when p_currency = 'IQD' then p_fx else null end, v_usd, coalesce(p_method, 'cash'), nullif(btrim(coalesce(p_note, '')), ''),
    coalesce(p_received_on, current_date), p_actor
  ) returning * into v_payment;

  if v_payment.method = 'cash' then
    v_ref := 'cargo-pay-' || v_payment.id::text;
    insert into public.ledger_cash_entries (
      branch, currency, direction, amount, fx_rate_to_usd, kind, entry_date, note, recorded_by, source, source_ref
    ) values (
      'hawler', v_payment.currency, 'in', v_payment.amount,
      case when v_payment.currency = 'USD' then 1 else round(1 / v_payment.fx_iqd_per_usd, 10) end,
      'cargo_payment', v_payment.received_on,
      left(concat_ws(' · ', 'کارگۆ', coalesce(v_payment.gc_code, v_payment.customer_label), v_payment.note), 500),
      p_actor, 'cargo-loads', v_ref
    );
    update public.cargo_payments set cash_source_ref = v_ref where id = v_payment.id returning * into v_payment;
  end if;

  perform public.cargo_recompute_payments(p_customer_key);
  return v_payment;
end;
$$;

-- Void a payment entered by mistake: it stays on record, the cash book gets a
-- reversing entry and the lines' status follows.
create or replace function public.cargo_void_payment_v1(p_payment_id uuid, p_actor uuid, p_reason text)
returns public.cargo_payments
language plpgsql
set search_path = ''
as $$
declare
  v_payment public.cargo_payments;
begin
  select * into v_payment from public.cargo_payments where id = p_payment_id for update;
  if v_payment.id is null then raise exception 'cargo_payment_not_found' using errcode = 'P0002'; end if;
  if v_payment.voided_at is not null then raise exception 'cargo_payment_already_voided' using errcode = 'P0001'; end if;
  update public.cargo_payments
    set voided_at = now(), voided_by = p_actor, void_reason = btrim(p_reason)
    where id = p_payment_id returning * into v_payment;
  if v_payment.cash_source_ref is not null then
    insert into public.ledger_cash_entries (
      branch, currency, direction, amount, fx_rate_to_usd, kind, entry_date, note, recorded_by, source, source_ref
    ) values (
      'hawler', v_payment.currency, 'out', v_payment.amount,
      case when v_payment.currency = 'USD' then 1 else round(1 / v_payment.fx_iqd_per_usd, 10) end,
      'cargo_payment_void', current_date,
      left(concat_ws(' · ', 'هەڵوەشاندنەوەی پارەی کارگۆ', coalesce(v_payment.gc_code, v_payment.customer_label), v_payment.void_reason), 500),
      p_actor, 'cargo-loads', v_payment.cash_source_ref || '-void'
    );
  end if;
  perform public.cargo_recompute_payments(v_payment.customer_key);
  return v_payment;
end;
$$;

revoke all on function public.cargo_erbil_scan_v1(text, uuid) from public, anon, authenticated;
revoke all on function public.cargo_deliver_v1(uuid[], uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.cargo_recompute_payments(text) from public, anon, authenticated;
revoke all on function public.cargo_record_payment_v1(text, uuid, text, text, uuid, text, numeric, numeric, text, text, date, uuid) from public, anon, authenticated;
revoke all on function public.cargo_void_payment_v1(uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.cargo_items_follow_payments() from public, anon, authenticated;
grant execute on function public.cargo_erbil_scan_v1(text, uuid) to service_role;
grant execute on function public.cargo_deliver_v1(uuid[], uuid, text, text, jsonb) to service_role;
grant execute on function public.cargo_recompute_payments(text) to service_role;
grant execute on function public.cargo_record_payment_v1(text, uuid, text, text, uuid, text, numeric, numeric, text, text, date, uuid) to service_role;
grant execute on function public.cargo_void_payment_v1(uuid, uuid, text) to service_role;

commit;
