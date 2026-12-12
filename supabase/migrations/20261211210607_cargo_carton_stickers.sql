-- Carton stickers for goods that arrive without a courier label (laptops,
-- hand-marked cartons, ...). Staff print one GC sticker per carton, for
-- example GC-244-7F3A09C2-C001 … C003. Each sticker code is kept in
-- cargo_parcels next to the courier tracking numbers, so:
--   * a scanned sticker names its customer, load and carton (2 / 3);
--   * the same carton cannot be received twice;
--   * stickers can be printed again from the line.
-- Existing rows are courier parcels (kind 'carrier').

begin;

alter table public.cargo_parcels
  add column if not exists kind text not null default 'carrier',
  add column if not exists carton_no integer,
  add column if not exists carton_total integer;

alter table public.cargo_parcels
  drop constraint if exists cargo_parcels_kind_check,
  drop constraint if exists cargo_parcels_carton_check;
alter table public.cargo_parcels
  add constraint cargo_parcels_kind_check check (kind in ('carrier', 'sticker')),
  add constraint cargo_parcels_carton_check check (
    (kind = 'carrier' and carton_no is null and carton_total is null)
    or (kind = 'sticker' and carton_total between 1 and 999 and carton_no between 1 and carton_total)
  );

-- A line's stickers and parcels are listed together, in the order printed.
-- This index also covers the item_id foreign key, so the single-column one goes.
create index if not exists cargo_parcels_item_kind_idx
  on public.cargo_parcels (item_id, kind, created_at);
drop index if exists public.cargo_parcels_item_idx;

comment on column public.cargo_parcels.kind is
  'carrier: a courier tracking number scanned on receipt; sticker: a GC carton sticker printed by staff.';
comment on column public.cargo_parcels.carton_no is
  'For a sticker: this carton''s number in its print batch (1 … carton_total).';

commit;
