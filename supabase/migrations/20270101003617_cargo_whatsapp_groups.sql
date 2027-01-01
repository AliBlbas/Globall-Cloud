-- Keep app search labels separate from destinations owned by a Cloud API sender.
-- The legacy directory trigger rewrites whatsapp_group_name. Neither that name
-- nor a user-editable whatsapp_group_id authorizes disclosure of a parcel.
begin;
set local lock_timeout = '3s';

create table gc_receiving.wa_bindings (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null,
  code text not null check (code ~ '^GC-[0-9]{1,20}$'),
  title text not null check (length(title) between 4 and 160),
  sender text check (sender ~ '^[0-9]{5,32}$'),
  destination text check (length(destination) between 5 and 256),
  roster text check (roster ~ '^[a-f0-9]{64}$'),
  approved_by uuid, approved_at timestamptz,
  check ((approved_by is null) = (approved_at is null)),
  check (approved_by is null or roster is not null),
  bound_by uuid not null, bound_at timestamptz not null default now(),
  retired_by uuid, retired_at timestamptz,
  check ((sender is null) = (destination is null)),
  check (destination is not null or roster is null),
  check ((retired_by is null) = (retired_at is null))
);
create unique index wa_one_customer on gc_receiving.wa_bindings(customer_id) where retired_at is null;
create unique index wa_one_code on gc_receiving.wa_bindings(code) where retired_at is null;
create unique index wa_one_destination on gc_receiving.wa_bindings(destination) where retired_at is null;

-- A lost response must not create a second delivery. This ledger survives an
-- unlink, a tracking correction, or a change of the operator's device.
create table gc_receiving.wa_transfers (
  id uuid primary key default gen_random_uuid(),
  binding_id uuid not null references gc_receiving.wa_bindings(id),
  item_id uuid not null,
  path text not null check (length(path) between 1 and 512),
  tracking text not null,
  actor uuid not null,
  claimed_at timestamptz not null default now(),
  state text not null default 'sending' check (state in ('sending','accepted','unknown','rejected')),
  finished_at timestamptz,
  provider_ref text check (length(provider_ref) between 1 and 512),
  check ((state='accepted') = (provider_ref is not null)),
  check ((state='sending') = (finished_at is null))
);
create unique index wa_transfer_once on gc_receiving.wa_transfers(path) where state <> 'rejected';
create index wa_transfer_binding on gc_receiving.wa_transfers(binding_id) where state='sending';
alter table gc_receiving.wa_bindings enable row level security;
alter table gc_receiving.wa_transfers enable row level security;
revoke all on gc_receiving.wa_bindings,gc_receiving.wa_transfers from public,anon,authenticated;
grant select,insert,update on gc_receiving.wa_bindings,gc_receiving.wa_transfers to service_role;

-- Service-only. Return one JSON row to avoid a PostgREST page silently
-- dropping customers after #1000. No customer names or messages are needed.
create function public.cargo_wa_directory_v1(p_actor uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin'))
    then raise exception 'gc_forbidden'; end if;
  return jsonb_build_object(
    'customers',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'code',gc_code) order by gc_code,id),'[]')
      from public.customer_directory where is_active and gc_code ~ '^GC-[0-9]{1,20}$'),
    'bindings',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'customer',customer_id,
      'code',code,'title',title,'destination',destination,'sender',sender) order by code),'[]')
      from gc_receiving.wa_bindings where retired_at is null));
end;
$$;

-- Never replace an existing association on import. An administrator can
-- retire an exact revision, then review and bind the replacement separately.
create function public.cargo_wa_bind_v1(p_actor uuid,p_rows jsonb,p_retire uuid)
returns integer language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  perform 1 from public.staff where id=p_actor and is_active and role in ('super_admin','admin') for share;
  if not found then raise exception 'gc_forbidden'; end if;
  if p_retire is not null and p_rows='[]'::jsonb then
    update gc_receiving.wa_bindings set retired_at=now(),retired_by=p_actor
      where id=p_retire and retired_at is null;
    if not found or exists (select 1 from gc_receiving.wa_transfers
        where binding_id=p_retire and state='sending') then raise exception 'wa_changed'; end if;
    return 1;
  end if;
  if p_retire is not null or jsonb_typeof(p_rows) is distinct from 'array'
    or jsonb_array_length(p_rows) not between 1 and 10000 then raise exception 'wa_invalid'; end if;
  insert into gc_receiving.wa_bindings(customer_id,code,title,sender,destination,bound_by)
    select d.id,x.code,x.title,x.sender,x.destination,p_actor
      from jsonb_to_recordset(p_rows) as x(customer uuid,code text,title text,sender text,destination text)
      join public.customer_directory d on d.id=x.customer and d.is_active and d.gc_code=x.code
      where not exists (select 1 from public.customer_directory other
        where other.is_active and other.gc_code=x.code and other.id<>x.customer)
      order by x.code for share of d;
  get diagnostics n = row_count;
  if n <> jsonb_array_length(p_rows) then raise exception 'wa_changed'; end if;
  return n;
end;
$$;

-- The browser supplies only an expected line revision, zero-based positions
-- and tracking numbers. Derive every storage key from the committed line.
-- A second call after media upload locks and rechecks the same revision
-- immediately before taking the one-use delivery claim.
create function public.cargo_wa_photos_v1(p_actor uuid,p_line jsonb,p_index integer,p_claim jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  i public.cargo_load_items;
  d public.customer_directory;
  b gc_receiving.wa_bindings;
  links jsonb;
  photos jsonb;
  f jsonb;
  ticket uuid;
  phone text;
  lid uuid := (p_line->>'load')::uuid;
begin
  perform gc_receiving.check_origin(p_actor,lid,'dubai');
  if p_claim is not null then
    perform 1 from public.staff where id=p_actor for share;
    perform 1 from public.cargo_loads where id=lid for share;
    perform gc_receiving.check_origin(p_actor,lid,'dubai');
  end if;
  select * into i from public.cargo_load_items where id=(p_line->>'item')::uuid
    and load_id=lid and directory_customer_id=(p_line->>'customer')::uuid
    and gc_code=p_line->>'code' and updated_at=(p_line->>'updated')::timestamptz
    and not coalesce(registered_in_erbil,false) and delivered_at is null and erbil_arrived_at is null for share;
  if not found then raise exception 'wa_changed'; end if;
  select * into d from public.customer_directory where id=i.directory_customer_id
    and gc_code=i.gc_code and is_active for share;
  if not found or exists (select 1 from public.customer_directory
    where gc_code=i.gc_code and is_active and id<>i.directory_customer_id) then raise exception 'wa_changed'; end if;
  phone := coalesce(nullif(btrim(d.whatsapp_phone),''),nullif(btrim(d.phone),''));
  select * into b from gc_receiving.wa_bindings where customer_id=d.id and code=i.gc_code
    and retired_at is null for update;
  if b.destination is not null then
    links := public.cargo_photo_waybills_v1(i.id);
    with files as (
      select (pos-1)::integer as idx,coalesce(photo->>'path',photo#>>'{}') as path
      from jsonb_array_elements(i.dubai_photos) with ordinality as t(photo,pos)
      where p_index is null or pos=p_index+1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'index',idx,'path',f1.path,'tracking',p.tracking_number,
        'status',case when t.id is null then 'new'
          when t.item_id=i.id and t.tracking=p.tracking_number and t.binding_id=b.id then t.state else 'unknown' end)
        order by idx),'[]')
      into photos from files f1 left join public.cargo_parcels p on
        p.tracking_number=links->f1.path->>'tracking' and links->f1.path->>'booked'='true'
        and p.item_id=i.id and p.load_id=i.load_id and p.directory_customer_id=d.id
        and p.gc_code=i.gc_code and p.kind='carrier'
      left join gc_receiving.wa_transfers t on t.path=f1.path and t.state<>'rejected';
  end if;
  if p_claim is not null then
    f := photos->0;
    if p_index is null or b.destination is null or b.id is distinct from (p_claim->>'binding')::uuid
      or (phone is null and b.approved_by is null) or phone is distinct from p_claim->>'phone'
      or f->>'status' is distinct from 'new' or f->>'tracking' is null
      or f->>'tracking' is distinct from p_claim->>'tracking'
      or f->>'path' is distinct from p_claim->>'path'
      or p_claim->>'roster' is null or (b.roster is not null and b.roster<>p_claim->>'roster')
      then raise exception 'wa_changed'; end if;
    if b.roster is null then
      update gc_receiving.wa_bindings set roster=p_claim->>'roster' where id=b.id;
    end if;
    insert into gc_receiving.wa_transfers(binding_id,item_id,path,tracking,actor)
      values(b.id,i.id,f->>'path',f->>'tracking',p_actor) returning id into ticket;
  end if;
  return jsonb_build_object('id',b.id,'title',b.title,'sender',b.sender,'destination',b.destination,
    'roster',b.roster,'phone',phone,'photos',photos,'ticket',ticket,'approved',b.approved_by is not null,
    'can_approve',exists(select 1 from public.staff where id=p_actor and is_active and role in ('admin','super_admin')));
end;
$$;

-- A missing contact number is common. Only a separate, explicit review
-- by an active administrator can pin this exact roster without a phone.
-- A known, mismatched number may never be overridden here.
create function public.cargo_wa_approve_v1(p_actor uuid,p_customer uuid,p_code text,p_binding uuid,p_roster text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.staff where id=p_actor and is_active and role in ('admin','super_admin') for share;
  if not found then raise exception 'gc_forbidden'; end if;
  perform 1 from public.customer_directory where id=p_customer and is_active and gc_code=p_code
    and coalesce(nullif(btrim(whatsapp_phone),''),nullif(btrim(phone),'')) is null for share;
  if not found then raise exception 'wa_changed'; end if;
  update gc_receiving.wa_bindings set roster=p_roster,approved_at=now(),approved_by=p_actor
    where id=p_binding and customer_id=p_customer and code=p_code and destination is not null
      and (roster is null or roster=p_roster) and retired_at is null and approved_by is null;
  if not found then raise exception 'wa_changed'; end if;
  return true;
end;
$$;

create function public.cargo_wa_finish_v1(p_actor uuid,p_ticket uuid,p_state text,p_reference text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update gc_receiving.wa_transfers set state=p_state,provider_ref=p_reference,finished_at=now()
    where id=p_ticket and actor=p_actor and state='sending' and p_state in ('accepted','rejected','unknown');
  if not found then raise exception 'wa_changed'; end if;
end;
$$;

revoke all on function public.cargo_wa_directory_v1(uuid),public.cargo_wa_bind_v1(uuid,jsonb,uuid),
  public.cargo_wa_approve_v1(uuid,uuid,text,uuid,text),
  public.cargo_wa_photos_v1(uuid,jsonb,integer,jsonb),public.cargo_wa_finish_v1(uuid,uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.cargo_wa_directory_v1(uuid),public.cargo_wa_bind_v1(uuid,jsonb,uuid),
  public.cargo_wa_approve_v1(uuid,uuid,text,uuid,text),
  public.cargo_wa_photos_v1(uuid,jsonb,integer,jsonb),public.cargo_wa_finish_v1(uuid,uuid,text,text)
  to service_role;
commit;
