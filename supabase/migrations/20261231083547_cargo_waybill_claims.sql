-- A reviewed number on a legacy photo also identifies an existing parcel.
-- Serialize new claims only. Do not rewrite old photos or change any totals.
begin;
set local lock_timeout = '2s';

-- Use the same per-number lock as pre-alert registration and corrections.
-- Try rather than wait: a batch may be claiming many numbers in either order.
-- The indexed checks run after acquiring the lock, including for older clients.
create function gc_receiving.guard_waybill_claim()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  code text;
  from_photo boolean := tg_table_schema = 'gc_receiving';
begin
  if from_photo then
    code := new.reference;
  else
    code := new.tracking_number;
  end if;
  -- Keep customer/carton identifiers and two complete scans joined by a
  -- keyboard out of carrier fields, including on older handheld clients.
  if code ~ '^(GCN?[-_]|GC[0-9]+$|GCBIN)'
     or code ~ '^(JT[A-Z]?[0-9]{9,13}|(49|50)[0-9]{12}|(YT|SF|JJ?D)[0-9]{10,18}|1Z[A-Z0-9]{16}){2,}$'
    then raise exception 'cargo_tracking_invalid'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('cargo_prealert_tracking:' || code, 0))
    then raise exception 'cargo_photo_changed'; end if;

  if from_photo then
    -- A booking that won the race must be linked by parcel ID on refresh.
    -- More photos of one item are allowed. A second owner is not.
    if exists (select 1 from public.cargo_parcels p where p.tracking_number=code)
      then raise exception 'cargo_photo_changed'; end if;
    if exists (select 1 from gc_receiving.photo_waybills w
        where w.reference=code and w.item_id<>new.item_id)
      then raise exception 'cargo_photo_other'; end if;
  elsif exists (select 1 from gc_receiving.photo_waybills w where w.reference=code) then
    -- A reference may only be corrected by reviewing the original gallery.
    -- Never turn it into a second physical piece, even on the same line.
    if tg_op='UPDATE' then raise exception 'cargo_tracking_taken'; end if;
    if exists (select 1 from gc_receiving.photo_waybills w
        where w.reference=code and w.item_id<>new.item_id)
      then raise exception 'cargo_photo_other'; end if;
    raise exception 'cargo_parcel_duplicate';
  end if;
  return new;
end;
$$;

revoke all on function gc_receiving.guard_waybill_claim() from public, anon, authenticated;
grant execute on function gc_receiving.guard_waybill_claim() to service_role;

-- PostgreSQL orders BEFORE triggers by name. Preserve the existing
-- gc_protect_carton_member duplicate/locked responses for sealed cartons.
create trigger gc_verify_carrier_claim
before insert or update of tracking_number, item_id, kind on public.cargo_parcels
for each row when (new.kind='carrier')
execute function gc_receiving.guard_waybill_claim();

create trigger gc_guard_photo_claim
before insert or update of reference, item_id on gc_receiving.photo_waybills
for each row when (new.reference is not null)
execute function gc_receiving.guard_waybill_claim();

-- Stop before uploading a long batch if any picture reuses a reviewed number.
-- Keep the existing zero-based index and do not disclose another customer's ID.
create or replace function public.cargo_photo_conflict_v1(p_customer_id uuid, p_tracks jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with photos as (
    select code, min(pos)-1 as idx from jsonb_array_elements_text(p_tracks)
      with ordinality as n(code,pos) group by code
  )
  select jsonb_build_object('index',f.idx,'duplicate',p.id is not null or
    (w.item_id is not null and i.directory_customer_id=p_customer_id) is true)
  from photos f
  left join public.cargo_parcels p on p.tracking_number=f.code
  left join gc_receiving.photo_waybills w on w.reference=f.code
  left join public.cargo_load_items i on i.id=w.item_id
  where p.id is not null or w.item_id is not null or exists (
    select 1 from public.cargo_prealerts a where a.tracking_number=f.code and a.status='waiting'
      and a.directory_customer_id is distinct from p_customer_id
  ) order by f.idx limit 1;
$$;
revoke all on function public.cargo_photo_conflict_v1(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cargo_photo_conflict_v1(uuid,jsonb) to service_role;

commit;
