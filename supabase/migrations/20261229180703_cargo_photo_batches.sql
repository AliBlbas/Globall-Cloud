-- One intake may contain up to 1,000 photos. A line merges many intakes for
-- the same customer and item type, so the old 60-per-line check cannot count
-- intakes. Keep the array check. The two other stages retain their own limits.
begin;
set local lock_timeout = '3s';

alter table public.cargo_load_items
  drop constraint if exists cargo_load_items_dubai_photos_check,
  add constraint cargo_load_items_dubai_photos_check
    check (jsonb_typeof(dubai_photos) = 'array') not valid;
alter table public.cargo_load_items validate constraint cargo_load_items_dubai_photos_check;

-- No public table or browser grants. Use invoker RPCs and grant access only
-- to this dedicated schema, never to the application's other private tables.
create schema gc_receiving;
revoke all on schema gc_receiving from public, anon, authenticated;
grant usage on schema gc_receiving to service_role;
create table gc_receiving.photo_batches (
  batch uuid primary key,
  actor uuid not null,
  load_id uuid not null,
  binding jsonb not null,
  total integer not null check (total between 1 and 1000),
  photos jsonb not null default '[]',
  chunks jsonb not null default '{}',
  expires_at timestamptz not null default (now() + interval '24 hours'),
  item_id uuid,
  claimed_at timestamptz,
  purged_at timestamptz,
  check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= total),
  check (item_id is null or claimed_at is null)
);
alter table gc_receiving.photo_batches enable row level security;
revoke all on gc_receiving.photo_batches from public, anon, authenticated;
grant select, insert, update on gc_receiving.photo_batches to service_role;
create index photo_batches_cleanup on gc_receiving.photo_batches (expires_at)
  where item_id is null and purged_at is null;

-- Mirror the field staff's origin scope. Recheck activity and status at each
-- append as well as at commit, including a batch resumed on another shift.
create function gc_receiving.check_origin(p_actor uuid, p_load_id uuid, p_origin text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from public.staff s where s.id = p_actor and s.is_active and (
      s.role in ('admin','super_admin')
      or (s.role='warehouse_uae' and p_origin='dubai')
      or (s.role='warehouse_china' and p_origin='china')
      or (s.role in ('warehouse','operations') and
          lower(btrim(coalesce(s.branch,'all'))) in ('','all',p_origin,case when p_origin='dubai' then 'uae' end))
    )
  ) then raise exception 'cargo_invalid_staff'; end if;
  if not exists (select 1 from public.cargo_loads l where l.id=p_load_id
      and coalesce(l.origin,'dubai')=p_origin and l.status='receiving')
    then raise exception 'cargo_load_not_receiving'; end if;
end;
$$;

-- Empty photos probe the committed offset before another Storage upload.
-- The ledger, not the phone, is the source of paths at finalization.
create function public.cargo_photo_stage_v1(
  p_batch uuid, p_actor uuid, p_load_id uuid, p_binding jsonb, p_total integer,
  p_offset integer, p_photos jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  b gc_receiving.photo_batches;
  n integer;
  pos integer;
  prefix text;
begin
  if p_batch is null or p_actor is null or p_load_id is null
     or jsonb_typeof(p_binding) is distinct from 'object' or length(p_binding::text)>16000
     or coalesce(p_binding->>'origin','') not in ('dubai','china','usa')
     or coalesce(p_binding->>'received_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or coalesce(p_total,0) not between 1 and 1000 or coalesce(p_offset,-1) not between 0 and p_total
     or jsonb_typeof(p_photos) is distinct from 'array'
  then raise exception 'cargo_photo_invalid'; end if;
  n := jsonb_array_length(p_photos);
  if n>8 or p_offset+n>p_total then raise exception 'cargo_photo_invalid'; end if;
  perform gc_receiving.check_origin(p_actor,p_load_id,p_binding->>'origin');
  insert into gc_receiving.photo_batches(batch,actor,load_id,binding,total)
    values(p_batch,p_actor,p_load_id,p_binding,p_total) on conflict(batch) do nothing;
  select * into strict b from gc_receiving.photo_batches where batch=p_batch for update;
  if b.actor<>p_actor or b.load_id<>p_load_id or b.total<>p_total or b.binding<>p_binding
    then raise exception 'cargo_photo_mismatch'; end if;
  if b.claimed_at is not null or (b.item_id is null and b.expires_at<=clock_timestamp())
    then raise exception 'cargo_photo_expired'; end if;
  pos := case when b.item_id is not null then b.total else jsonb_array_length(b.photos) end;
  if n=0 or p_offset<pos then
    -- An ACK lost after commit can be replayed only from a real chunk boundary.
    if p_offset<pos and not (b.chunks ? p_offset::text)
       or (n>0 and (b.chunks->>p_offset::text)::integer is distinct from n)
      then raise exception 'cargo_photo_offset'; end if;
    return jsonb_strip_nulls(jsonb_build_object('next_offset',pos,'item_id',b.item_id,
      'duplicate',case when n>0 or b.item_id is not null then true end));
  end if;
  if p_offset<>pos then raise exception 'cargo_photo_offset'; end if;
  prefix := 'cargo/' || p_load_id::text || '/' || (p_binding->>'origin') || '/' || (p_binding->>'received_on') || '/';
  if exists (
    select 1 from jsonb_array_elements(p_photos) p
    where jsonb_typeof(p)<>'object' or not (p ?& array['path','at'])
       or p - 'path' - 'at' <> '{}'::jsonb
       or coalesce(p->>'path','') !~ ('^'||prefix||'[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}-[a-zA-Z0-9_.-]{1,60}$')
       or coalesce(p->>'at','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?Z$'
  ) or (select count(distinct p->>'path') from jsonb_array_elements(b.photos || p_photos) p) <> pos+n
    then raise exception 'cargo_photo_invalid'; end if;
  update gc_receiving.photo_batches set photos=photos || p_photos,
    chunks=chunks || jsonb_build_object(p_offset::text,n), expires_at=clock_timestamp()+interval '24 hours'
    where batch=p_batch;
  return jsonb_build_object('next_offset',pos+n);
end;
$$;

-- Keep the batch lock until both the existing registered/anonymous receipt
-- and the tombstone commit. No duplicate quantity, scan or audit on replay.
create function public.cargo_photo_receive_v1(
  p_batch uuid, p_actor uuid, p_load_id uuid, p_binding jsonb, p_total integer, p_args jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  b gc_receiving.photo_batches;
  item public.cargo_load_items;
  a jsonb := p_args;
begin
  select * into b from gc_receiving.photo_batches where batch=p_batch for update;
  if not found or b.actor is distinct from p_actor or b.load_id is distinct from p_load_id
     or b.binding is distinct from p_binding or b.total is distinct from p_total
    then raise exception 'cargo_photo_mismatch'; end if;
  if b.claimed_at is not null or (b.item_id is null and b.expires_at<=clock_timestamp())
    then raise exception 'cargo_photo_expired'; end if;
  if b.item_id is not null then
    select * into item from public.cargo_load_items where id=b.item_id and load_id=b.load_id;
    if not found then raise exception 'cargo_photo_item_missing'; end if;
    return jsonb_build_object('item',to_jsonb(item),'replayed',true);
  end if;
  if jsonb_array_length(b.photos)<>b.total then raise exception 'cargo_photo_incomplete'; end if;
  perform gc_receiving.check_origin(p_actor,p_load_id,p_binding->>'origin');
  if jsonb_typeof(a) is distinct from 'object' or a ?| array['p_photos','p_session']
     or (a->>'p_customer_id') is distinct from (b.binding->>'customer_id')
     or (a->>'p_gc_code') is distinct from (b.binding->>'gc_code')
     or (a->>'p_label') is distinct from (b.binding->>'label')
     or (a->>'p_item_type') is distinct from (b.binding->>'item_type')
     or (a->>'p_tracking') is distinct from (b.binding->>'tracking')
     or (a->>'p_received_on') is distinct from (b.binding->>'received_on')
     or (a->>'p_boxes') is distinct from (b.binding->>'boxes')
     or (a->>'p_pieces') is distinct from (b.binding->>'pieces')
     or (a->>'p_dubai_weight_kg') is distinct from (b.binding->>'weight')
     or (a->>'p_cbm') is distinct from (b.binding->>'cbm')
     or (a->>'p_carrier') is distinct from (b.binding->>'carrier')
     or (a->>'p_read_method') is distinct from (b.binding->>'read_method')
     or (a->>'p_review') is distinct from (b.binding->>'review')
    then raise exception 'cargo_photo_mismatch'; end if;

  if a->>'p_tracking' is not null then
    select * into strict item from public.cargo_receive_reviewed_v1(
      p_load_id,(a->>'p_customer_id')::uuid,a->>'p_gc_code',a->>'p_label',a->>'p_item_type',
      (a->>'p_boxes')::integer,(a->>'p_pieces')::integer,(a->>'p_dubai_weight_kg')::numeric,
      (a->>'p_cbm')::numeric,(a->>'p_received_on')::date,b.photos,(a->>'p_rate_usd_per_kg')::numeric,
      p_actor,a->>'p_tracking',a->>'p_carrier',a->>'p_read_method',a->'p_review',
      (a->>'p_prealert_id')::uuid,(a->>'p_confirmed')::boolean);
  else
    select * into strict item from public.cargo_receive_line_v2(
      p_load_id,(a->>'p_customer_id')::uuid,a->>'p_gc_code',a->>'p_label',a->>'p_item_type',
      (a->>'p_boxes')::integer,(a->>'p_pieces')::integer,(a->>'p_dubai_weight_kg')::numeric,
      (a->>'p_cbm')::numeric,(a->>'p_received_on')::date,b.photos,(a->>'p_rate_usd_per_kg')::numeric,
      p_actor,null,a->>'p_carrier',a->>'p_read_method');
  end if;
  update gc_receiving.photo_batches set item_id=item.id, photos='[]' where batch=p_batch;
  return jsonb_build_object('item',to_jsonb(item),'replayed',false);
end;
$$;

-- Claim a single abandoned batch. A failed Storage deletion can be retried
-- after the lease, but its paths can never again be attached to an intake.
create function public.cargo_photo_expired_v1()
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare b gc_receiving.photo_batches;
begin
  select * into b from gc_receiving.photo_batches
    where item_id is null and purged_at is null and expires_at<=now()
      and (claimed_at is null or claimed_at<now()-interval '10 minutes')
    order by expires_at limit 1 for update skip locked;
  if not found then return null; end if;
  update gc_receiving.photo_batches set claimed_at=clock_timestamp() where batch=b.batch;
  return jsonb_build_object('batch',b.batch,'paths',jsonb_path_query_array(b.photos,'$[*].path'));
end;
$$;
create function public.cargo_photo_purged_v1(p_batch uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update gc_receiving.photo_batches set photos='[]',chunks='{}',purged_at=clock_timestamp()
    where batch=p_batch and item_id is null and claimed_at is not null and purged_at is null;
end;
$$;

revoke all on function gc_receiving.check_origin(uuid,uuid,text),
  public.cargo_photo_stage_v1(uuid,uuid,uuid,jsonb,integer,integer,jsonb),
  public.cargo_photo_receive_v1(uuid,uuid,uuid,jsonb,integer,jsonb),
  public.cargo_photo_expired_v1(), public.cargo_photo_purged_v1(uuid) from public,anon,authenticated;
grant execute on function gc_receiving.check_origin(uuid,uuid,text),
  public.cargo_photo_stage_v1(uuid,uuid,uuid,jsonb,integer,integer,jsonb),
  public.cargo_photo_receive_v1(uuid,uuid,uuid,jsonb,integer,jsonb),
  public.cargo_photo_expired_v1(), public.cargo_photo_purged_v1(uuid) to service_role;
commit;
