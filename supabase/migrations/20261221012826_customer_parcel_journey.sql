-- Optional customer handover protection. These are not login credentials.
-- Each secret is returned only to its authenticated customer, once, and never logged in trip fields.
create table public.gc_receipt_codes (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null,
  customer_id uuid not null,
  issued_to uuid not null,
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  digest bytea,
  attempts smallint not null default 0 check(attempts between 0 and 5),
  cancelled_at timestamptz,
  verified_at timestamptz,
  verified_by uuid,
  check(num_nonnulls(verified_at,cancelled_at)<=1),
  check((verified_by is null)=(verified_at is null)),
  check((digest is null)=(cancelled_at is not null or verified_at is not null or attempts=5))
);
create unique index gc_receipt_pending on public.gc_receipt_codes(item_id) where cancelled_at is null and verified_at is null;
create index gc_receipt_requests on public.gc_receipt_codes(customer_id,issued_at desc);
create index gc_receipt_history on public.gc_receipt_codes(item_id,issued_at desc);
alter table public.gc_receipt_codes enable row level security;
revoke all on public.gc_receipt_codes from public,anon,authenticated,service_role;
grant select,insert on public.gc_receipt_codes to service_role;
grant update(attempts,digest,cancelled_at,verified_at,verified_by) on public.gc_receipt_codes to service_role;
create policy gc_receipt_server on public.gc_receipt_codes to service_role using(true) with check(true);

-- The same active account, line and customer are checked on every page. Include other
-- goods in the same physical carton only when they also belong to this customer.
create function public.gc_customer_journey_v1(p_user uuid,p_customer uuid,p_item uuid,p_skip int)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  line public.gc_erbil_receipt_lines;
  trip public.cargo_loads;
  eta date; estimate boolean; entries jsonb; pin public.gc_receipt_codes;
begin
  if p_skip is null or p_skip<0 or p_skip>1000000 then raise exception 'gc_invalid'; end if;
  if not exists(select 1 from public.customer_directory c where c.id=p_customer and c.auth_user_id=p_user and c.is_active)
    then return null; end if;
  select * into line from public.gc_erbil_receipt_lines where id=p_item and directory_customer_id=p_customer;
  if not found then return null; end if;
  select * into trip from public.cargo_loads where id=line.load_id;
  if not found then return null; end if;
  if line.erbil_arrived_at is null and line.delivered_at is null then
    select eta_day,estimated into eta,estimate from public.gc_transit_board where kind='load' and id=line.load_id;
  end if;
  select * into pin from public.gc_receipt_codes
    where item_id=p_item and customer_id=p_customer and cancelled_at is null order by issued_at desc limit 1;

  with related as (
    select distinct packed_carton_id from public.cargo_parcels where item_id=p_item
      and load_id=line.load_id and directory_customer_id=p_customer and packed_carton_id is not null
  ), labelled as (
    select p.tracking_number as tracking,p.kind,p.received_on,p.created_at as registered_at,
      i.item_type,p.item_id=p_item as selected,b.code as carton,b.sealed_at,h.scanned_at as loaded_at,
      p.erbil_scanned_at as received_at,coalesce(i.delivered_at,p.delivered_at) as delivered_at
    from public.cargo_parcels p join public.cargo_load_items i on i.id=p.item_id and i.load_id=p.load_id
      and i.directory_customer_id=p_customer
    left join public.cargo_packed_cartons b on b.id=p.packed_carton_id and b.reopened_at is null
      and b.load_id=p.load_id and b.directory_customer_id=p_customer
    left join public.gc_loading_checks h on h.load_id=p.load_id and h.pass=trip.loading_pass
      and h.unit_id=coalesce(b.id,p.id) and h.voided_at is null
    where p.load_id=line.load_id and p.directory_customer_id=p_customer
      and (p.item_id=p_item or b.id in(select packed_carton_id from related))
    order by coalesce(b.code,p.tracking_number),p.tracking_number limit 41 offset p_skip
  )
  select coalesce(jsonb_agg(to_jsonb(l) order by coalesce(l.carton,l.tracking),l.tracking),'[]'::jsonb)
    into entries from labelled l;
  return jsonb_build_object('item',p_item,'shipped_at',trip.shipped_at,'eta_day',eta,'estimated',coalesce(estimate,false),
    'arrived_at',line.erbil_arrived_at,'delivered_at',line.delivered_at,'rows',entries-40,'more',jsonb_array_length(entries)>40,
    'can_issue',trip.status<>'closed' and line.erbil_arrived_at is not null and line.delivered_at is null
      and line.expected>0 and line.scanned=line.expected and line.pending_packed=0,
    'protected',pin.id is not null and pin.verified_at is null,'verified_at',case when line.delivered_at is not null then pin.verified_at end);
end $$;

create function public.gc_receipt_request_v1(p_user uuid,p_customer uuid,p_item uuid,p_issue boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  nonce uuid:=gen_random_uuid(); stamp timestamptz; pin text; line public.gc_erbil_receipt_lines;
begin
  -- Serialize requests per account, and with all delivery writes to this line.
  perform 1 from public.customer_directory where id=p_customer and auth_user_id=p_user and is_active for update;
  if not found or p_issue is null then return null; end if;
  perform 1 from public.cargo_load_items where id=p_item and directory_customer_id=p_customer and delivered_at is null for update;
  if not found then return null; end if;
  stamp:=clock_timestamp();
  if p_issue then
    select * into line from public.gc_erbil_receipt_lines where id=p_item;
    if not found or line.erbil_arrived_at is null or line.expected<=0 or line.scanned<>line.expected or line.pending_packed>0
        or exists(select 1 from public.cargo_loads where id=line.load_id and status='closed') then return null; end if;
    if (select count(*) from public.gc_receipt_codes where customer_id=p_customer and item_id=p_item
        and issued_at>stamp-interval '1 hour')>=10 or
       (select count(*) from public.gc_receipt_codes where customer_id=p_customer and issued_at>stamp-interval '1 hour')>=100 then
      return jsonb_build_object('limited',true);
    end if;
  end if;
  update public.gc_receipt_codes set cancelled_at=stamp,digest=null
    where item_id=p_item and customer_id=p_customer and cancelled_at is null and verified_at is null;
  if not p_issue then return jsonb_build_object('cancelled',true); end if;
  -- The first UUID field is fully random, independent from the salt. Preserve leading zeros.
  pin:=lpad(((('x'||left(gen_random_uuid()::text,8))::bit(32)::bigint)%100000000)::text,8,'0');
  insert into public.gc_receipt_codes(id,item_id,customer_id,issued_to,issued_at,expires_at,digest)
    values(nonce,p_item,p_customer,p_user,stamp,stamp+interval '10 minutes',sha256(convert_to(nonce::text||pin,'UTF8')));
  return jsonb_build_object('pin',pin,'expires_at',stamp+interval '10 minutes','lifetime',600);
end $$;

-- Even older clients, batch updates and privileged status actions cannot accidentally
-- skip a customer-requested check. Expiry never silently opts the customer out.
create function private.gc_receipt_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if ((old.delivered_at is null and new.delivered_at is not null)
       or new.directory_customer_id is distinct from old.directory_customer_id)
     and exists(select 1 from public.gc_receipt_codes where item_id=old.id and cancelled_at is null and verified_at is null)
    then raise exception 'gc_receipt_required'; end if;
  return new;
end $$;
revoke all on function private.gc_receipt_guard() from public,anon,authenticated;
create trigger gc_receipt_guard before update of delivered_at,directory_customer_id on public.cargo_load_items
  for each row execute function private.gc_receipt_guard();

-- Only a verified handover may spend a code. Both success and the original photo,
-- receiver, itinerary, inventory and audit writes commit (or roll back) together.
create function public.gc_receipt_deliver_v1(
  p_actor uuid,p_pin text,p_item uuid,p_driver text,p_receiver text,p_photos jsonb,
  p_trip uuid,p_key uuid,p_stop uuid,p_revision int,p_fields jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  target uuid; line public.cargo_load_items; token public.gc_receipt_codes; updated jsonb;
begin
  if p_pin is null or p_pin!~'^[0-9]{8}$' then raise exception 'gc_invalid'; end if;
  if not exists(select 1 from public.staff s where id=p_actor and is_active and active is not false
     and (role in ('super_admin','admin','accountant','warehouse_erbil','driver','delivery')
       or (role in ('warehouse','operations') and coalesce(lower(branch),'all') in ('all','hawler','erbil'))))
     then raise exception 'gc_forbidden'; end if;
  if p_trip is not null then
    if public.gc_trip_check(p_actor,p_key,p_trip,'delivered',p_stop,p_revision,p_fields)
      then return jsonb_build_object('saved',p_key); end if;
    select item_id into target from public.gc_trip_stops where id=p_stop and trip_id=p_trip;
    if target is null or p_fields->>'photo' is null then raise exception 'gc_invalid'; end if;
  else
    target:=p_item;
    if p_photos is null or jsonb_typeof(p_photos)<>'array' or jsonb_array_length(p_photos)=0 then raise exception 'gc_invalid'; end if;
  end if;
  select * into line from public.cargo_load_items where id=target for update;
  if not found or line.delivered_at is not null or line.erbil_arrived_at is null then raise exception 'gc_conflict'; end if;
  select * into token from public.gc_receipt_codes where item_id=target and customer_id=line.directory_customer_id
    and cancelled_at is null and verified_at is null for update;
  if not found or token.expires_at<=clock_timestamp() or token.attempts>=5
     or not exists(select 1 from public.customer_directory where id=token.customer_id and auth_user_id=token.issued_to and is_active)
     then return jsonb_build_object('mismatch',true); end if;
  if token.digest is distinct from sha256(convert_to(token.id::text||p_pin,'UTF8')) then
    update public.gc_receipt_codes set attempts=attempts+1,digest=case when attempts>=4 then null else digest end where id=token.id;
    return jsonb_build_object('mismatch',true);
  end if;
  update public.gc_receipt_codes set verified_at=clock_timestamp(),verified_by=p_actor,digest=null where id=token.id;
  if p_trip is not null then
    return jsonb_build_object('saved',public.gc_trip_update(p_actor,p_key,p_trip,'delivered',p_stop,p_revision,p_fields));
  end if;
  select jsonb_agg(to_jsonb(i)) into updated from public.cargo_deliver_v1(array[target],p_actor,p_driver,p_receiver,p_photos) i;
  if updated is null or jsonb_array_length(updated)<>1 then raise exception 'gc_conflict'; end if;
  return jsonb_build_object('items',updated);
end $$;

revoke all on function public.gc_customer_journey_v1(uuid,uuid,uuid,int),
  public.gc_receipt_request_v1(uuid,uuid,uuid,boolean),
  public.gc_receipt_deliver_v1(uuid,text,uuid,text,text,jsonb,uuid,uuid,uuid,int,jsonb) from public,anon,authenticated;
grant execute on function public.gc_customer_journey_v1(uuid,uuid,uuid,int),
  public.gc_receipt_request_v1(uuid,uuid,uuid,boolean),
  public.gc_receipt_deliver_v1(uuid,text,uuid,text,text,jsonb,uuid,uuid,uuid,int,jsonb) to service_role;
