-- A photo belongs to one line. Many photos can point at the same carrier
-- parcel. Follow its id through corrections and removal. A reviewed caption
-- on a historical photo must never book goods, change packing or charge money.
begin;
set local lock_timeout = '3s';

create table gc_receiving.photo_waybills (
  item_id uuid not null references public.cargo_load_items(id) on delete cascade,
  path text not null check (length(path) between 1 and 512),
  parcel_id uuid references public.cargo_parcels(id) on delete cascade,
  reference text check (reference ~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$'),
  primary key (item_id,path),
  check ((parcel_id is null) <> (reference is null))
);
create index photo_waybills_parcel on gc_receiving.photo_waybills(parcel_id);
create index photo_waybills_ref on gc_receiving.photo_waybills(reference) where reference is not null;
alter table gc_receiving.photo_waybills enable row level security;
revoke all on gc_receiving.photo_waybills from public,anon,authenticated;
grant select,insert,update,delete on gc_receiving.photo_waybills to service_role;

-- The keys stay inside the Edge Function. Existing receipts already have
-- an authoritative first-photo path, even if they predate this migration.
create function public.cargo_photo_waybills_v1(p_item_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with links as (
    select w.path, coalesce(p.tracking_number,w.reference) as code,
      w.parcel_id is not null as booked
    from gc_receiving.photo_waybills w
    left join public.cargo_parcels p on p.item_id=w.item_id and p.id=w.parcel_id and p.kind='carrier'
    where w.item_id=p_item_id and (p.id is not null or w.reference is not null)
    union all
    select p.photo_path, min(p.tracking_number), true
    from public.cargo_parcels p
    where p.item_id=p_item_id and p.kind='carrier' and p.photo_path is not null
      and not exists (select 1 from gc_receiving.photo_waybills w where w.item_id=p.item_id and w.path=p.photo_path)
    group by p.photo_path having count(*)=1
  )
  select coalesce(jsonb_object_agg(path,jsonb_build_object('tracking',code,'booked',booked)), '{}')
    from links;
$$;

-- Check every code before upload. Return just the first conflicting photo
-- index, never another line's tracking data or recipient.
create function public.cargo_photo_conflict_v1(p_customer_id uuid, p_tracks jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with photos as (
    select code, min(pos)-1 as idx from jsonb_array_elements_text(p_tracks)
      with ordinality as n(code,pos) group by code
  )
  select jsonb_build_object('index',f.idx,'duplicate',p.id is not null)
  from photos f left join public.cargo_parcels p on p.tracking_number=f.code
  where p.id is not null or exists (
    select 1 from public.cargo_prealerts a where a.tracking_number=f.code and a.status='waiting'
      and a.directory_customer_id is distinct from p_customer_id
  ) or exists (
    select 1 from gc_receiving.photo_waybills w join public.cargo_load_items i on i.id=w.item_id
    where w.reference=f.code and i.directory_customer_id is distinct from p_customer_id
  ) order by f.idx limit 1;
$$;

-- Additional waybills on a single intake are committed WITH the normal
-- checked receipt. No loop of separate quantity/weight writes or messages.
-- The API binds the ordered list's digest to every upload part.
create function public.cargo_receive_photo_links_v1(
  p_batch uuid, p_actor uuid, p_load_id uuid, p_binding jsonb, p_total integer,
  p_args jsonb, p_photos jsonb, p_tracks jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  photos jsonb;
  result jsonb;
  line_id uuid;
  codes text[];
  staff_name text;
  owner_id uuid := (p_args->>'p_customer_id')::uuid;
begin
  if p_total is null or p_total not between 2 and 1000
     or jsonb_typeof(p_tracks) is distinct from 'array' or jsonb_array_length(p_tracks)<>p_total
     or (p_tracks->>0) is distinct from (p_args->>'p_tracking')
     or coalesce(p_binding->>'photo_key','') !~ '^[0-9a-f]{64}$'
     or exists (select 1 from jsonb_array_elements(p_tracks) t where jsonb_typeof(t)<>'string'
        or (t#>>'{}') ~ '^GCN?-' or (t#>>'{}') !~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$')
    then raise exception 'cargo_photo_invalid'; end if;
  select array_agg(distinct n) into codes from jsonb_array_elements_text(p_tracks) n;
  if owner_id is null or (p_binding->>'photo_pieces')::boolean is not true
      or (p_binding->>'stickers')::boolean is not false or (p_args->>'p_confirmed')::boolean is true
      or (p_args->>'p_boxes')::integer is distinct from 0
      or (p_args->>'p_pieces')::integer is distinct from cardinality(codes)
    then raise exception 'cargo_photo_quantity'; end if;

  -- For a direct upload (<=8), stage and finalize in the same transaction.
  -- Large uploads arrive in the existing resumable, actor-bound batch.
  if p_photos is not null then
    if jsonb_array_length(p_photos)<>p_total then raise exception 'cargo_photo_invalid'; end if;
    perform public.cargo_photo_stage_v1(p_batch,p_actor,p_load_id,p_binding,p_total,0,p_photos);
  end if;
  select b.photos into photos from gc_receiving.photo_batches b where b.batch=p_batch for update;
  result := public.cargo_photo_receive_v1(p_batch,p_actor,p_load_id,p_binding,p_total,p_args);
  if (result->>'replayed')::boolean then return result; end if;
  line_id := (result#>>'{item,id}')::uuid;
  if line_id is null or jsonb_array_length(photos)<>p_total then raise exception 'cargo_photo_invalid'; end if;

  if cardinality(codes)>1 then
    -- The existing review handles the first parcel. An additional label
    -- cannot inherit that customer's override or a different pre-alert.
    perform 1 from public.cargo_prealerts a where a.tracking_number=any(codes)
      and a.status='waiting' order by a.tracking_number for update;
    if exists (select 1 from public.cargo_prealerts a where a.tracking_number=any(codes)
      and a.status='waiting' and a.directory_customer_id is distinct from owner_id)
      or exists (select 1 from gc_receiving.photo_waybills w join public.cargo_load_items i on i.id=w.item_id
        where w.reference=any(codes) and i.directory_customer_id is distinct from owner_id)
      then raise exception 'cargo_photo_other'; end if;
    begin
      insert into public.cargo_parcels (tracking_number,load_id,item_id,directory_customer_id,
        gc_code,received_on,photo_path,read_method,created_by)
      select n.code, p_load_id, line_id, owner_id, p_args->>'p_gc_code',
        (p_args->>'p_received_on')::date, photos->(min(n.pos)::integer-1)->>'path','manual',p_actor
      from jsonb_array_elements_text(p_tracks) with ordinality as n(code,pos)
      where n.code<>p_args->>'p_tracking' group by n.code order by n.code;
    exception when unique_violation then raise exception 'cargo_parcel_duplicate';
    end;
    select s.full_name into staff_name from public.staff s where s.id=p_actor and s.is_active;
    insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
      values (p_actor,staff_name,'cargo.photo_receive',line_id::text,
        jsonb_build_object('tracking',codes,'photos',p_total,'load_id',p_load_id)::text);
  end if;

  insert into gc_receiving.photo_waybills(item_id,path,parcel_id)
    select line_id, photos->(n.pos::integer-1)->>'path', p.id
    from jsonb_array_elements_text(p_tracks) with ordinality as n(code,pos)
    join public.cargo_parcels p on p.item_id=line_id and p.tracking_number=n.code and p.kind='carrier';
  if (select count(*) from gc_receiving.photo_waybills w
      join jsonb_array_elements(photos) f on f->>'path'=w.path where w.item_id=line_id)<>p_total
    then raise exception 'cargo_photo_mismatch'; end if;
  return result;
end;
$$;

-- Immutable identity and old values are checked under the line lock. Only
-- the Edge Function derives paths from server storage, never a browser URL.
create function public.cargo_tag_photos_v1(
  p_item_id uuid, p_actor uuid, p_stage text, p_updated_at timestamptz,
  p_customer_id uuid, p_changes jsonb
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  item public.cargo_load_items;
  origin text;
  staff_name text;
  files jsonb;
  current_links jsonb;
  count_changes integer;
begin
  if p_stage is null or p_stage not in ('origin','erbil')
     or jsonb_typeof(p_changes) is distinct from 'array'
     or jsonb_array_length(p_changes) not between 1 and 1000
    then raise exception 'cargo_photo_invalid'; end if;
  select * into item from public.cargo_load_items where id=p_item_id for update;
  if not found or p_updated_at is null or item.updated_at is distinct from p_updated_at
     or item.directory_customer_id is distinct from p_customer_id
    then raise exception 'cargo_photo_changed'; end if;
  select case when p_stage='erbil' then 'erbil' else coalesce(l.origin,'dubai') end into origin
    from public.cargo_loads l where l.id=item.load_id;
  select s.full_name into staff_name from public.staff s where s.id=p_actor and s.is_active and (
    s.role in ('admin','super_admin')
    or (s.role='warehouse_uae' and origin='dubai')
    or (s.role='warehouse_china' and origin='china')
    or (s.role='warehouse_erbil' and origin='erbil')
    or (s.role in ('warehouse','operations') and lower(btrim(coalesce(s.branch,'all')))
       in ('','all',origin,case when origin='dubai' then 'uae' when origin='erbil' then 'hawler' end))
  );
  if not found then raise exception 'cargo_invalid_staff'; end if;
  files := case when p_stage='origin' then item.dubai_photos else item.erbil_photos end;
  count_changes := jsonb_array_length(p_changes);
  if (select count(distinct c->>'path') from jsonb_array_elements(p_changes) c)<>count_changes
     or exists (select 1 from jsonb_array_elements(p_changes) c where
       not (c ?& array['path','before','tracking']) or
       (c->>'tracking' is not null and (c->>'tracking' ~ '^GCN?-' or c->>'tracking' !~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$')))
     or (select count(distinct c->>'path') from jsonb_array_elements(p_changes) c
       join jsonb_array_elements(files) f on coalesce(f->>'path',f#>>'{}')=c->>'path')<>count_changes
    then raise exception 'cargo_photo_invalid'; end if;
  current_links := public.cargo_photo_waybills_v1(p_item_id);
  if exists (select 1 from jsonb_array_elements(p_changes) c
    where (current_links->(c->>'path')->>'tracking') is distinct from (c->>'before')
      or (current_links->(c->>'path')->>'booked')::boolean)
    then raise exception 'cargo_photo_changed'; end if;

  -- An old photo may name a parcel not recorded during intake. Save only a
  -- reference in that case, with no side effects on shipment or accounting.
  if exists (select 1 from jsonb_array_elements(p_changes) c
      join public.cargo_parcels p on p.tracking_number=c->>'tracking'
      where p.item_id<>p_item_id or p.kind<>'carrier')
    or exists (select 1 from jsonb_array_elements(p_changes) c
      join public.cargo_prealerts a on a.tracking_number=c->>'tracking' and a.status='waiting'
      where a.directory_customer_id is distinct from item.directory_customer_id)
    or exists (select 1 from jsonb_array_elements(p_changes) c
      join gc_receiving.photo_waybills w on w.reference=c->>'tracking' where w.item_id<>p_item_id)
    then raise exception 'cargo_photo_other'; end if;
  delete from gc_receiving.photo_waybills w using jsonb_array_elements(p_changes) c
    where w.item_id=p_item_id and w.path=c->>'path' and w.parcel_id is null;
  insert into gc_receiving.photo_waybills(item_id,path,parcel_id,reference)
    select p_item_id, c->>'path', p.id, case when p.id is null then c->>'tracking' end
    from jsonb_array_elements(p_changes) c left join public.cargo_parcels p
      on p.item_id=p_item_id and p.kind='carrier' and p.tracking_number=c->>'tracking'
    where c->>'tracking' is not null;
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values (p_actor,staff_name,'cargo.photo_tags',p_item_id::text,
      jsonb_build_object('stage',p_stage,'changes',(select jsonb_agg(c-'path') from jsonb_array_elements(p_changes) c))::text);
  return count_changes;
end;
$$;

-- Arrival photos are evidence for existing goods, not another intake.
create function public.cargo_erbil_photo_links_v1(
  p_item_id uuid, p_weight_kg numeric, p_cbm numeric, p_photos jsonb,
  p_actor uuid, p_tracks jsonb
) returns setof public.cargo_load_items language plpgsql security invoker set search_path = '' as $$
declare
  item public.cargo_load_items;
  changes jsonb;
begin
  if jsonb_typeof(p_tracks) is distinct from 'array' or jsonb_array_length(p_tracks) not between 1 and 8
     or jsonb_array_length(p_tracks) is distinct from jsonb_array_length(p_photos)
    then raise exception 'cargo_photo_invalid'; end if;
  select * into strict item from public.cargo_erbil_arrival_v2(p_item_id,p_weight_kg,p_cbm,p_photos,p_actor);
  select jsonb_agg(jsonb_build_object('path',p_photos->(t.pos::integer-1)->>'path',
            'before',null,'tracking',t.code))
    into changes from jsonb_array_elements_text(p_tracks) with ordinality as t(code,pos) where t.code is not null;
  perform public.cargo_tag_photos_v1(item.id,p_actor,'erbil',item.updated_at,item.directory_customer_id,changes);
  return next item;
end;
$$;

revoke all on function public.cargo_photo_waybills_v1(uuid), public.cargo_photo_conflict_v1(uuid,jsonb),
  public.cargo_receive_photo_links_v1(uuid,uuid,uuid,jsonb,integer,jsonb,jsonb,jsonb),
  public.cargo_tag_photos_v1(uuid,uuid,text,timestamptz,uuid,jsonb),
  public.cargo_erbil_photo_links_v1(uuid,numeric,numeric,jsonb,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cargo_photo_waybills_v1(uuid), public.cargo_photo_conflict_v1(uuid,jsonb),
  public.cargo_receive_photo_links_v1(uuid,uuid,uuid,jsonb,integer,jsonb,jsonb,jsonb),
  public.cargo_tag_photos_v1(uuid,uuid,text,timestamptz,uuid,jsonb),
  public.cargo_erbil_photo_links_v1(uuid,numeric,numeric,jsonb,uuid,jsonb) to service_role;
commit;
