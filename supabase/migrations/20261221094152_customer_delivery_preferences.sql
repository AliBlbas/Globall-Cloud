-- Only a verified directory/auth pair can use its own address book.
-- This never creates a delivery request. No recipient, phone or proof is copied.
create table public.gc_delivery_preferences (
  customer_id uuid not null references public.customer_directory(id) on delete cascade,
  user_id uuid not null,
  addresses jsonb not null default '{}' check(jsonb_typeof(addresses)='object'
    and addresses - array['home','shop','office']::text[]='{}'::jsonb and octet_length(addresses::text)<=4800),
  combine_notice boolean not null default false,
  dismissed text check(dismissed ~ '^[a-f0-9]{64}$'),
  version uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(customer_id,user_id)
);
alter table public.gc_delivery_preferences enable row level security;
revoke all on public.gc_delivery_preferences from public,anon,authenticated,service_role;
grant select,insert on public.gc_delivery_preferences to service_role;
grant update(addresses,combine_notice,dismissed,version,updated_at) on public.gc_delivery_preferences to service_role;
create policy gc_preferences_server on public.gc_delivery_preferences to service_role using(true) with check(true);

-- Derive a single, current invitation. The request screen re-reads and versions
-- its own batch and the exact set of holds. Never send messages from this RPC.
create function public.gc_erbil_notice_v1(p_user uuid,p_customer uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare hidden text; result jsonb;
begin
  select d.dismissed into hidden from public.gc_delivery_preferences d
    join public.customer_directory c on c.id=d.customer_id and c.auth_user_id=d.user_id and c.is_active
    where d.customer_id=p_customer and d.user_id=p_user and d.combine_notice;
  if not found then return null; end if;
  with batches as materialized (
    select b.* from public.gc_erbil_batches_v1 b where b.customer_id=p_customer and not b.assigned
  ), waiting as (
    select * from batches where held
  ), fresh as (
    select b.* from batches b where not b.held and b.ready
      and b.present_at>(select min(held_at) from waiting)
      and not exists(select 1 from public.gc_erbil_current_v1 c where c.item_id=any(b.items) and c.load_id=b.load_id)
      and not exists(select 1 from waiting where not ready or request_id is null)
    order by b.present_at desc,b.item_id limit 1
  ), members as (
    select * from waiting union all select * from fresh
  ), counts as (
    select b.held,b.version,u.item,q.total,
      q.total>0 and q.total>=coalesce(i.boxes,0) as labelled
    from members b cross join lateral unnest(b.items) u(item)
    join public.cargo_load_items i on i.id=u.item
    cross join lateral (
      select count(*) as total from public.cargo_parcels p where p.item_id=u.item and p.load_id=b.load_id
        and p.directory_customer_id=p_customer and p.kind='carrier' and p.delivered_at is null
    ) q
  ), totals as (
    select case when bool_and(labelled) then 'parcels' else 'loads' end as unit,
      case when bool_and(labelled) then sum(total) filter(where held) else (select count(*) from waiting) end as stored,
      case when bool_and(labelled) then sum(total) filter(where not held) else 1 end as received,
      encode(sha256(convert_to(jsonb_agg(jsonb_build_array(version,item,total) order by item)::text,'UTF8')),'hex') as token
    from counts
  )
  select jsonb_build_object('item',b.item_id,'code',b.load_code,'unit',t.unit,'held',t.stored,
    'new',t.received,'token',t.token) into result
  from fresh b cross join totals t where t.token is distinct from hidden;
  return result;
end $$;
revoke all on function public.gc_erbil_notice_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.gc_erbil_notice_v1(uuid,uuid) to service_role;

create function public.gc_delivery_preferences_v1(p_user uuid,p_customer uuid,p_value jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  saved public.gc_delivery_preferences; mode text:=p_value->>'op'; slot text:=p_value->>'slot';
  city text:=btrim(p_value->>'city'); address text:=btrim(p_value->>'address');
  book jsonb; enabled boolean; rev text; allowed text[];
begin
  if p_user is null or p_customer is null then raise exception 'gc_forbidden'; end if;
  if p_value is not null then
    if jsonb_typeof(p_value) is distinct from 'object' or octet_length(p_value::text)>1800
      or mode is null or mode not in ('save','remove','notice','dismiss','pick') then raise exception 'gc_invalid'; end if;
    allowed:=case mode
      when 'pick' then array['op','slot']
      when 'save' then array['op','version','slot','city','address']
      when 'remove' then array['op','version','slot']
      when 'notice' then array['op','version','enabled']
      else array['op','token'] end;
    if p_value - allowed<>'{}'::jsonb or not p_value ?& allowed
      or (mode in ('save','remove','pick') and (slot is null or slot not in ('home','shop','office')))
      or (mode='save' and (jsonb_typeof(p_value->'city')<>'string' or jsonb_typeof(p_value->'address')<>'string'
        or length(city) not between 2 and 42 or length(address) not between 4 and 200
        or (city||address)~U&'[[:cntrl:]\202A-\202E\2066-\2069]'))
      or (mode='notice' and jsonb_typeof(p_value->'enabled')<>'boolean')
      or (mode='dismiss' and coalesce(p_value->>'token','')!~'^[a-f0-9]{64}$')
      or (mode not in ('dismiss','pick') and jsonb_typeof(p_value->'version')<>'string')
      then raise exception 'gc_invalid';end if;
    -- Serialize the first insert as well as edits on two devices.
    if mode<>'pick' then perform pg_advisory_xact_lock(hashtextextended('gc:delivery:'||p_customer::text,0)); end if;
  end if;
  perform 1 from public.customer_directory where id=p_customer and auth_user_id=p_user and is_active for share;
  if not found then raise exception 'gc_forbidden'; end if;
  select * into saved from public.gc_delivery_preferences where customer_id=p_customer and user_id=p_user;
  book:=coalesce(saved.addresses,'{}'::jsonb);enabled:=coalesce(saved.combine_notice,false);
  rev:=coalesce(saved.version::text,'new');
  if mode='pick' then
    if not (book ? slot) then raise exception 'gc_conflict';end if;
    return jsonb_build_object('place',book->slot);
  elsif mode='dismiss' then
    if saved.dismissed is distinct from (p_value->>'token') then
      if (public.gc_erbil_notice_v1(p_user,p_customer)->>'token') is distinct from (p_value->>'token')
        then raise exception 'gc_conflict';end if;
      update public.gc_delivery_preferences set dismissed=p_value->>'token',updated_at=clock_timestamp()
        where customer_id=p_customer and user_id=p_user;
    end if;
    return jsonb_build_object('dismissed',true);
  elsif mode='save' then
    book:=jsonb_set(book,array[slot],jsonb_build_object('city',city,'address',address));
  elsif mode='remove' then book:=book-slot;
  elsif mode='notice' then enabled:=(p_value->>'enabled')::boolean; end if;
  if book is distinct from coalesce(saved.addresses,'{}'::jsonb) or enabled is distinct from coalesce(saved.combine_notice,false) then
    if (p_value->>'version') is distinct from rev then raise exception 'gc_conflict';end if;
    insert into public.gc_delivery_preferences(customer_id,user_id,addresses,combine_notice)
      values(p_customer,p_user,book,enabled)
      on conflict(customer_id,user_id) do update set
        addresses=excluded.addresses,combine_notice=excluded.combine_notice,version=gen_random_uuid(),updated_at=clock_timestamp(),
        dismissed=case when excluded.combine_notice then gc_delivery_preferences.dismissed end
      returning version::text into rev;
  end if;
  return jsonb_build_object('version',rev,'addresses',book,'enabled',enabled);
end $$;
revoke all on function public.gc_delivery_preferences_v1(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.gc_delivery_preferences_v1(uuid,uuid,jsonb) to service_role;

create function public.gc_erbil_choice_v2(p_user uuid,p_customer uuid,p_actor uuid,p_item uuid,p_key uuid,p_value jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare detail jsonb; row_data public.gc_erbil_portal_v1; leg jsonb;
begin
  detail:=public.gc_erbil_choice_v1(p_user,p_customer,p_actor,p_item,p_key,p_value);
  if p_actor is null and p_key is null and detail->>'available'='true' then
    -- The order screen can label shortcuts without downloading the addresses.
    detail:=detail||jsonb_build_object('saved_slots',array(
      select jsonb_object_keys(d.addresses) from public.gc_delivery_preferences d
      where d.customer_id=p_customer and d.user_id=p_user));
  end if;
  if p_key is not null or (detail#>>'{current,mode}') is distinct from 'forward' then return detail;end if;
  select * into row_data from public.gc_erbil_portal_v1 where item_id=p_item and (p_actor is not null or customer_id=p_customer);
  if not found then raise exception 'gc_conflict';end if;
  if row_data.shipment is not null then
    leg:=jsonb_build_object('state',row_data.transit,'carrier',row_data.carrier,'tracking',row_data.tracking,
      'sent',row_data.sent_at,'finished',row_data.finished_at);
    if p_actor is not null then
      leg:=leg||jsonb_build_object('id',row_data.shipment);
      if row_data.transit='returned' then
        select leg||jsonb_build_object('return_note',r.note,'outcome',r.id) into leg
          from public.gc_iraq_members m join public.gc_iraq_results r on r.id=m.result_id
          where m.shipment_id=row_data.shipment and m.item_id=p_item;
      end if;
    end if;
    detail:=detail||jsonb_build_object('local_delivery',leg);
  end if;
  if p_actor is not null and (row_data.shipment is null or row_data.transit='carrier') then
    detail:=detail||jsonb_build_object('manifest',public.gc_iraq_manifest_v1(row_data.request_id,row_data.shipment));
  end if;
  return detail;
end $$;
revoke all on function public.gc_erbil_choice_v2(uuid,uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.gc_erbil_choice_v2(uuid,uuid,uuid,uuid,uuid,jsonb) to service_role;
