-- An instruction is never a shipment, cash entry or completed handover.
-- Keep one immutable request and a revision for each covered cargo line.
create table public.gc_erbil_requests (
  id uuid primary key,
  fingerprint bytea not null,
  created_at timestamptz not null default clock_timestamp(),
  source text not null check(source in ('portal','phone','whatsapp','office')),
  staff_id uuid references public.staff(id),
  customer_id uuid,
  mode text not null check(mode in ('pickup','forward','hold')),
  city text, address text, recipient text, phone text,
  customer_pays boolean not null,
  combined boolean not null,
  check ((source='portal')=(staff_id is null) and (source<>'portal' or customer_id is not null)),
  check (not combined or (customer_id is not null and mode<>'hold')),
  check (case when mode='forward' then
    customer_pays and city is not null and length(btrim(city)) between 2 and 42
    and address is not null and length(btrim(address)) between 4 and 200
    and recipient is not null and length(btrim(recipient)) between 2 and 100
    and phone is not null and phone ~ '^[+]9647[0-9]{9}$'
    else not customer_pays and city is null and address is null and recipient is null and phone is null end)
);
create index gc_erbil_by_customer on public.gc_erbil_requests(customer_id,created_at desc) where customer_id is not null;
create index gc_erbil_by_operator on public.gc_erbil_requests(staff_id,created_at desc) where staff_id is not null;
create table public.gc_erbil_request_items (
  item_id uuid not null references public.cargo_load_items(id),
  revision int not null check(revision>0),
  request_id uuid not null references public.gc_erbil_requests(id),
  load_id uuid not null references public.cargo_loads(id),
  primary key(item_id,revision),
  unique(request_id,item_id)
);
create index gc_erbil_recent on public.gc_erbil_request_items(item_id,revision desc) include(request_id,load_id);
create index gc_erbil_item_load on public.gc_erbil_request_items(load_id);
alter table public.gc_erbil_requests enable row level security;
alter table public.gc_erbil_request_items enable row level security;
revoke all on public.gc_erbil_requests,public.gc_erbil_request_items from public,anon,authenticated,service_role;
grant select,insert on public.gc_erbil_requests,public.gc_erbil_request_items to service_role;
create policy erbil_requests_server on public.gc_erbil_requests to service_role using(true) with check(true);
create policy erbil_items_server on public.gc_erbil_request_items to service_role using(true) with check(true);

create view public.gc_erbil_current_v1 with (security_invoker=true) as
  select c.*,r.mode,r.customer_id,r.created_at,r.source,r.staff_id,r.city,r.recipient,r.phone,r.address,r.customer_pays,r.combined
  from (select distinct on (item_id) item_id,load_id,request_id,revision
    from public.gc_erbil_request_items order by item_id,revision desc) c
  join public.gc_erbil_requests r on r.id=c.request_id;

-- Group by the directory identifier and the load. Similar names never join
-- walk-in goods. Keep all product types of a sealed carton together.
create view public.gc_erbil_batches_v1 with (security_invoker=true) as
with entries as (
  select i.id,i.directory_customer_id as customer_id,i.load_id,l.load_code,l.origin,
    i.customer_label,i.gc_code,i.item_type,i.pieces,
    i.expected-i.shared as expected,i.scanned-i.shared_scanned as scanned,
    least(i.erbil_arrived_at,first_scan.at) as present_at,
    i.erbil_arrived_at is not null and i.pending_packed=0 and (i.registered=0 or i.scanned=i.expected) as ready,
    exists(select 1 from public.gc_trip_stops t where t.item_id=i.id and t.status in ('assigned','out','delayed')) as assigned,
    r.request_id,r.mode,r.city,r.created_at
  from public.gc_erbil_receipt_lines i join public.cargo_loads l on l.id=i.load_id and l.status='arrived'
  left join public.gc_erbil_current_v1 r on r.item_id=i.id and r.load_id=i.load_id
  left join lateral (select min(p.erbil_scanned_at) as at from public.cargo_parcels p
    where p.item_id=i.id and p.load_id=i.load_id and p.erbil_scanned_at is not null) first_scan on true
  where i.delivered_at is null
)
select e.load_id,e.customer_id,e.load_code,e.origin,
  (array_agg(e.id order by e.id))[1] as item_id,array_agg(e.id order by e.id) as items,
  max(e.gc_code) as gc_code,max(e.customer_label) as customer_label,
  count(*)::int as lines,sum(e.expected) as expected,sum(e.scanned) as scanned,sum(coalesce(e.pieces,0)) as pieces,
  min(e.present_at) as present_at,bool_and(e.ready) as ready,bool_or(e.assigned) as assigned,
  case when count(distinct e.request_id)=1 and count(e.request_id)=count(*) then (array_agg(e.request_id))[1] end as request_id,
  coalesce(bool_or(e.mode='hold'),false) as held,
  min(e.created_at) filter(where e.mode='hold') as held_at,
  string_agg(distinct e.item_type,', ' order by e.item_type) as goods,
  encode(sha256(convert_to(jsonb_agg(jsonb_build_array(e.id,e.load_id,e.customer_id,e.gc_code,e.customer_label,e.item_type,
    e.pieces,e.expected,e.scanned,e.ready,e.assigned,e.request_id) order by e.id)::text,'UTF8')),'hex') as version
from entries e
group by e.load_id,e.customer_id,e.load_code,e.origin,case when e.customer_id is null then e.id end
having bool_or(e.present_at is not null);
revoke all on public.gc_erbil_current_v1,public.gc_erbil_batches_v1 from public,anon,authenticated,service_role;
grant select on public.gc_erbil_current_v1,public.gc_erbil_batches_v1 to service_role;

-- A compact projection for the scanner. It never includes the contact details.
create view public.gc_erbil_release_v1 with (security_invoker=true) as
  select c.item_id,c.request_id,c.mode,c.city,coalesce(b.assigned,false) as assigned,
    coalesce(b.ready and b.request_id=c.request_id,false) as ready
  from public.gc_erbil_current_v1 c left join public.gc_erbil_batches_v1 b
    on b.load_id=c.load_id and b.customer_id is not distinct from c.customer_id and c.item_id=any(b.items);
revoke all on public.gc_erbil_release_v1 from public,anon,authenticated,service_role;
grant select on public.gc_erbil_release_v1 to service_role;

-- The calling Edge function supplies exactly one verified identity. A read
-- returns what the customer is agreeing to. A write compares the entire set
-- again under the same row locks used by route planning and handover.
create function public.gc_erbil_choice_v1(p_user uuid,p_customer uuid,p_actor uuid,p_item uuid,p_key uuid,p_value jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  portal boolean:=p_actor is null;
  base public.cargo_load_items;
  batch public.gc_erbil_batches_v1;
  req public.gc_erbil_requests;
  op text:=p_value->>'mode';
  src text:=case when p_actor is null then 'portal' else p_value->>'source' end;
  dest text:=nullif(btrim(p_value->>'city'),'');
  addr text:=nullif(btrim(p_value->>'address'),'');
  person text:=nullif(btrim(p_value->>'recipient'),'');
  mobile text:=nullif(btrim(p_value->>'phone'),'');
  also boolean:=coalesce(p_value->'combine'='true'::jsonb,false);
  idem bytea; snapshot text; held jsonb; newer jsonb; selected uuid[]; joined uuid[];
  signature text; recent jsonb; active_order jsonb;
begin
  if portal then
    if p_user is null or p_customer is null or not exists(select 1 from public.customer_directory c
      where c.id=p_customer and c.auth_user_id=p_user and c.is_active)
      then raise exception 'gc_forbidden'; end if;
  elsif p_user is not null or p_customer is not null or ('hawler'=any(public.gc_depots(p_actor))) is not true or not exists(
    select 1 from public.staff where id=p_actor and is_active and active is not false
      and (role<>'warehouse_erbil' or lower(btrim(branch)) in ('all','hawler','erbil'))
  ) then raise exception 'gc_forbidden'; end if;
  if p_item is null or (p_key is null)<>(p_value is null) then raise exception 'gc_invalid'; end if;
  select * into base from public.cargo_load_items i where i.id=p_item and (not portal or i.directory_customer_id=p_customer);
  if not found then raise exception 'gc_forbidden'; end if;

  if p_key is not null then
    if jsonb_typeof(p_value) is distinct from 'object' or octet_length(p_value::text)>4000
       or exists(select 1 from jsonb_each(p_value) f where key not in
         ('version','mode','source','combine','confirmed','customer_pays','city','address','recipient','phone')
         or (key in ('city','address','recipient','phone','source','mode','version') and jsonb_typeof(f.value)<>'string'))
       or op is null or op not in ('hold','pickup','forward')
       or src is null or (not portal and src not in ('phone','whatsapp','office'))
       or (p_value->'confirmed') is distinct from 'true'::jsonb
       or (p_value->'combine') is null or jsonb_typeof(p_value->'combine')<>'boolean'
       or (p_value->'customer_pays') is distinct from to_jsonb(op='forward')
       or (also and (op='hold' or base.directory_customer_id is null))
       or (op='forward' and (dest is null or length(dest) not between 2 and 42
         or addr is null or length(addr) not between 4 and 200
         or person is null or length(person) not between 2 and 100
         or mobile is null or mobile!~'^[+]9647[0-9]{9}$'
         or (dest||addr||person)~'[[:cntrl:]]'))
       or (op<>'forward' and coalesce(dest,addr,person,mobile) is not null)
    then raise exception 'gc_invalid'; end if;
    idem:=sha256(convert_to(jsonb_build_array(p_user,p_customer,p_actor,p_item,p_value)::text,'UTF8'));
    perform pg_advisory_xact_lock(hashtextextended('gc.erbil.request.'||p_key::text,0));
    select * into req from public.gc_erbil_requests where id=p_key;
    if found then
      if req.fingerprint=idem then
        return jsonb_build_object('saved',p_key,'replayed',true,'items',
          (select jsonb_agg(item_id) from public.gc_erbil_current_v1 where request_id=p_key));
      end if;
      raise exception 'gc_conflict';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('gc.erbil.owner.'||coalesce(base.directory_customer_id,base.id)::text,0));
    if portal then
      perform 1 from public.customer_directory where id=p_customer and auth_user_id=p_user and is_active for share;
      if not found then raise exception 'gc_forbidden'; end if;
    end if;
    -- Include the other open loads of this same account. A new choice
    -- cannot race a driver assignment or release an unseen held load.
    perform 1 from public.cargo_load_items i where i.delivered_at is null
      and (i.id=p_item or i.directory_customer_id=base.directory_customer_id) order by i.id for update;
    perform 1 from public.cargo_loads l where l.status='arrived' and exists (
      select 1 from public.cargo_load_items i where i.load_id=l.id and i.delivered_at is null
        and (i.id=p_item or i.directory_customer_id=base.directory_customer_id)) order by l.id for share;
    if not exists(select 1 from public.cargo_load_items i where i.id=p_item and i.load_id=base.load_id
      and i.directory_customer_id is not distinct from base.directory_customer_id and i.delivered_at is null)
      then raise exception 'gc_conflict'; end if;
  end if;

  select * into batch from public.gc_erbil_batches_v1 b where b.load_id=base.load_id
    and b.customer_id is not distinct from base.directory_customer_id and p_item=any(b.items);
  if not found then
    if p_key is not null then raise exception 'gc_conflict'; end if;
    return jsonb_build_object('available',false,'delivered',base.delivered_at is not null);
  end if;
  select * into req from public.gc_erbil_requests where id=batch.request_id;
  select coalesce(jsonb_agg(jsonb_build_object('code',a.load_code,'lines',a.lines,'goods',a.goods)
           order by a.item_id),'[]'),
    coalesce(string_agg(a.version,',' order by a.item_id),'')
    into held,signature from public.gc_erbil_batches_v1 a
    where a.customer_id=batch.customer_id and a.load_id<>batch.load_id and a.held and not a.assigned;
  snapshot:=encode(sha256(convert_to(batch.version||signature,'UTF8')),'hex');
  if p_key is null then
    if batch.held then
      select jsonb_build_object('item',a.item_id,'code',a.load_code) into newer from public.gc_erbil_batches_v1 a
        where a.customer_id=batch.customer_id and a.load_id<>batch.load_id and not a.held
          and not a.assigned and a.present_at>batch.held_at order by a.present_at desc,a.item_id limit 1;
    end if;
    if req.id is not null then
      active_order:=jsonb_build_object('mode',req.mode,'source',req.source,'at',req.created_at,'customer_pays',req.customer_pays,
        'city',req.city,'address',req.address,'recipient',req.recipient,'phone',req.phone,'combined',req.combined,
        'request',case when not portal then req.id end);
    end if;
    select coalesce(jsonb_agg(to_jsonb(h) order by h.revision desc),'[]') into recent from (
       select j.revision,r.mode,r.created_at as at,r.source,
         case when not portal then s.full_name end as operator
       from public.gc_erbil_request_items j join public.gc_erbil_requests r on r.id=j.request_id
       left join public.staff s on s.id=r.staff_id where j.item_id=p_item and j.load_id=batch.load_id
         and r.customer_id is not distinct from batch.customer_id order by j.revision desc limit 5
    ) h;
    return jsonb_build_object('available',true,'item',p_item,'version',snapshot,'code',batch.load_code,
      'name',batch.customer_label,'gc',batch.gc_code,'goods',batch.goods,'lines',batch.lines,'pieces',batch.pieces,
      'expected',batch.expected,'scanned',batch.scanned,'ready',batch.ready,'assigned',batch.assigned,
      'held',held,'is_held',batch.held,'next',newer,'current',active_order,'history',recent,'at',batch.present_at);
  end if;
  if snapshot is distinct from (p_value->>'version') or batch.assigned then raise exception 'gc_conflict'; end if;
  if (select count(*) from public.gc_erbil_request_items x join public.gc_erbil_requests f on x.request_id=f.id
      where x.item_id=p_item and f.created_at>now()-interval '10 minutes' and f.staff_id is not distinct from p_actor)>=30
    then raise exception 'gc_rate_limit'; end if;
  selected:=batch.items;
  if also then
    select array_agg(u.id order by u.id) into joined from public.gc_erbil_batches_v1 a cross join lateral unnest(a.items) u(id)
      where a.customer_id=batch.customer_id and a.load_id<>batch.load_id and a.held and not a.assigned;
    if joined is null then raise exception 'gc_conflict'; end if;
    selected:=selected||joined;
  end if;
  insert into public.gc_erbil_requests(id,fingerprint,source,staff_id,customer_id,mode,city,address,recipient,phone,customer_pays,combined)
    values(p_key,idem,src,p_actor,batch.customer_id,op,dest,addr,person,mobile,op='forward',also);
  insert into public.gc_erbil_request_items(request_id,item_id,revision,load_id)
    select p_key,i.id,coalesce(c.revision,0)+1,i.load_id from public.cargo_load_items i
    left join public.gc_erbil_current_v1 c on c.item_id=i.id
    where i.id=any(selected) and i.directory_customer_id is not distinct from batch.customer_id
      and i.delivered_at is null order by i.id;
  if (select count(*) from public.gc_erbil_request_items where request_id=p_key)<>cardinality(selected)
    then raise exception 'gc_conflict'; end if;
  return jsonb_build_object('saved',p_key,'replayed',false,'items',selected);
end $$;

-- No private address, recipient or phone in the queue or its search keys.
create function public.gc_erbil_board_v1(p_actor uuid,p_tab text,p_city text,p_find text,p_skip int)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  result jsonb; q text:=lower(nullif(trim(p_find),''));
begin
  if ('hawler'=any(public.gc_depots(p_actor))) is not true or not exists(
    select 1 from public.staff where id=p_actor and is_active and active is not false
      and (role<>'warehouse_erbil' or lower(btrim(branch)) in ('all','hawler','erbil'))
  ) then raise exception 'gc_forbidden'; end if;
  if p_tab is null or p_tab not in ('all','waiting','pickup','hold','forward','next') or length(q)>100 or length(p_city)>42
    or p_skip is null or p_skip not between 0 and 1000000 then raise exception 'gc_invalid'; end if;
  -- The newest non-held arrival can be computed once per account. A held
  -- batch cannot match itself. Null directory IDs never match one another.
  with batch as (
    select b.item_id,b.customer_label,b.gc_code,b.goods,b.lines,b.load_code,b.origin,b.expected,b.scanned,
      b.present_at,b.ready,b.assigned,b.request_id,b.held,b.held_at,b.customer_id,
      max(b.present_at) filter(where not b.held and not b.assigned) over(partition by b.customer_id) as latest
    from public.gc_erbil_batches_v1 b
  ),
  listed as materialized (
    select b.item_id,b.customer_label,b.gc_code,b.goods,b.lines,b.load_code,b.origin,b.expected,b.scanned,
      b.present_at,b.ready,b.assigned,coalesce(r.mode,case when b.held then 'hold' else 'waiting' end) as mode,
      r.city,r.source,r.created_at,r.combined,
      (b.held and b.customer_id is not null and b.latest>b.held_at) is true as next_arrived
    from batch b left join public.gc_erbil_requests r on r.id=b.request_id
  ), matches as (
    select * from listed a where (p_tab='all' or a.mode=p_tab or (p_tab='next' and a.next_arrived))
      and (nullif(p_city,'') is null or p_city=a.city)
      and (q is null or strpos(lower(a.customer_label),q)>0 or strpos(lower(a.load_code),q)>0
           or strpos(lower(a.city),q)>0 or translate(lower(a.gc_code),' -','')=translate(q,' -',''))
  )
  select jsonb_build_object('total',(select count(*) from matches),'skip',p_skip,'tab',p_tab,
    'counts',jsonb_build_object('all',count(*),'waiting',count(*) filter(where mode='waiting'),
      'forward',count(*) filter(where mode='forward'),'pickup',count(*) filter(where mode='pickup'),
      'hold',count(*) filter(where mode='hold'),'next',count(*) filter(where next_arrived)),
    'cities',coalesce((select jsonb_agg(distinct city order by city) from listed where city is not null),'[]'),
    'rows',coalesce((select jsonb_agg(to_jsonb(m)) from (select * from matches
      order by next_arrived desc,assigned,coalesce(created_at,present_at),item_id limit 20 offset p_skip) m),'[]'))
  into result from listed;
  return result;
end $$;


-- A stale browser, quick action or bulk update must never dismiss a hold.
-- The two proof-checked paths below bind approval to the current request and
-- exact items in this transaction. Old flows keep working for unrequested goods.
create function private.gc_erbil_guard_v1() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  line uuid; active_order public.gc_erbil_current_v1;
begin
  if tg_table_name='cargo_loads' then
    if old.status='arrived' and new.status is distinct from old.status and exists(
      select 1 from public.gc_erbil_current_v1 r join public.cargo_load_items i on i.id=r.item_id
      where r.load_id=old.id and i.delivered_at is null
    ) then raise exception 'gc_choice_changed'; end if;
    return new;
  end if;
  if tg_table_name='cargo_parcels' then
    line:=old.item_id;
  else
    line:=old.id;
  end if;
  if line is null then return new; end if;
  select * into active_order from public.gc_erbil_current_v1 where item_id=line;
  if not found then return new; end if;
  if tg_table_name='cargo_load_items' then
    if (old.load_id,old.directory_customer_id,old.gc_code) is distinct from (new.load_id,new.directory_customer_id,new.gc_code)
      then raise exception 'gc_choice_changed'; end if;
  elsif (old.item_id,old.load_id) is distinct from (new.item_id,new.load_id) then
    raise exception 'gc_choice_changed';
  end if;
  if old.delivered_at is null and new.delivered_at is not null then
    if active_order.mode='hold' then raise exception 'gc_on_hold'; end if;
    if (nullif(current_setting('gc.erbil_handover',true),'')::jsonb->>line::text) is distinct from active_order.request_id::text
      then raise exception 'gc_choice_changed'; end if;
  end if;
  return new;
end $$;
revoke all on function private.gc_erbil_guard_v1() from public,anon,authenticated,service_role;
create trigger gc_erbil_instruction before update of delivered_at,load_id,directory_customer_id,gc_code
  on public.cargo_load_items for each row execute function private.gc_erbil_guard_v1();
create trigger gc_erbil_instruction before update of delivered_at,item_id,load_id
  on public.cargo_parcels for each row execute function private.gc_erbil_guard_v1();
create trigger gc_erbil_instruction before update of status
  on public.cargo_loads for each row execute function private.gc_erbil_guard_v1();

create function public.gc_erbil_handover_v1(p_item_ids uuid[],p_actor uuid,p_driver text,p_receiver text,
  p_photos jsonb,p_pin text,p_requests jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  ticket uuid; covered jsonb; ready boolean; mode text; result jsonb; parcel uuid;
  previous text:=current_setting('gc.erbil_handover',true);
begin
  if ('hawler'=any(public.gc_depots(p_actor))) is not true or not exists(
    select 1 from public.staff where id=p_actor and is_active and active is not false
      and (role<>'warehouse_erbil' or lower(btrim(branch)) in ('all','hawler','erbil'))
  ) then raise exception 'gc_forbidden'; end if;
  if p_item_ids is null or cardinality(p_item_ids) not between 1 and 200
    or nullif(btrim(p_receiver),'') is null or length(btrim(p_receiver)) not between 2 and 120
    or jsonb_typeof(p_photos) is distinct from 'array' or jsonb_array_length(p_photos)=0
    or jsonb_typeof(p_requests) is distinct from 'object' or (p_pin is not null and cardinality(p_item_ids)<>1)
    then raise exception 'gc_invalid'; end if;
  perform 1 from public.cargo_load_items i where i.id=any(p_item_ids) order by i.id for update;
  if exists(select 1 from public.gc_erbil_current_v1 c where c.item_id=any(p_item_ids) and c.mode='hold')
    then raise exception 'gc_on_hold'; end if;
  select c.request_id,c.mode,jsonb_object_agg(c.item_id::text,c.request_id),bool_and(exists(
      select 1 from public.gc_erbil_batches_v1 b where b.load_id=c.load_id and b.request_id=c.request_id
        and c.item_id=any(b.items) and b.ready and not b.assigned))
    into ticket,mode,covered,ready
    from public.gc_erbil_current_v1 c where c.item_id=any(p_item_ids)
    group by c.request_id,c.mode having count(*)=cardinality(p_item_ids);
  if ticket is null or ready is not true or covered is distinct from p_requests then raise exception 'gc_choice_changed'; end if;
  if mode='forward' and (nullif(btrim(p_driver),'') is null or length(btrim(p_driver)) not between 2 and 80)
    then raise exception 'gc_invalid'; end if;
  if mode='pickup' and nullif(btrim(p_driver),'') is not null then raise exception 'gc_pickup_only'; end if;
  for parcel in select id from public.cargo_parcels where item_id=any(p_item_ids) order by id loop
    perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||parcel::text,0));
    if (select kind from public.gc_stock_events where depot='hawler' and parcel_id=parcel and kind<>'move'
      order by created_at desc,id limit 1) in ('damage','hold') then raise exception 'gc_blocked'; end if;
  end loop;
  perform set_config('gc.erbil_handover',covered::text,true);
  if p_pin is not null then
    result:=public.gc_receipt_deliver_v1(p_actor,p_pin,p_item_ids[1],p_driver,p_receiver,p_photos,null,null,null,null,null);
  else
    select jsonb_build_object('items',jsonb_agg(to_jsonb(i))) into result from
      public.cargo_deliver_v1(p_item_ids,p_actor,p_driver,p_receiver,p_photos) i;
    if jsonb_array_length(result->'items') is distinct from cardinality(p_item_ids) then raise exception 'gc_conflict'; end if;
  end if;
  perform set_config('gc.erbil_handover',coalesce(previous,''),true);
  return result;
end $$;

revoke all on function public.gc_erbil_choice_v1(uuid,uuid,uuid,uuid,uuid,jsonb),
  public.gc_erbil_board_v1(uuid,text,text,text,int),public.gc_erbil_handover_v1(uuid[],uuid,text,text,jsonb,text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.gc_erbil_choice_v1(uuid,uuid,uuid,uuid,uuid,jsonb),
  public.gc_erbil_board_v1(uuid,text,text,text,int),public.gc_erbil_handover_v1(uuid[],uuid,text,text,jsonb,text,jsonb)
  to service_role;

-- Keep the existing trip grants, proof, signatures, stock gates and audit.
-- Planners see the city only. Full directions are live only on the assigned trip.
create or replace view public.gc_trip_sources with (security_invoker=true) as
  select 'cargo'::text as kind, i.id, l.load_code as reference, i.gc_code, i.directory_customer_id as customer_ref,
    l.origin as warehouse, i.boxes::integer boxes, i.item_type as goods, i.erbil_arrived_at as ready_at,
    i.delivered_at is not null as complete,
    (i.erbil_arrived_at is not null and i.delivered_at is null and l.status<>'closed'
      and not exists(select 1 from public.gc_erbil_release_v1 d where d.item_id=i.id
        and (d.mode<>'forward' or not d.ready))) is true as ready
  from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
  union all
  select 'shipment',s.id,coalesce(nullif(s.tracking_number,''),nullif(s.tracking_id,''),s.id::text),s.customer_gc_code,
    s.directory_customer_id,s.origin_key,s.carton_count,s.cargo_type,coalesce(s.tracking_updated_at,s.created_at at time zone 'Asia/Baghdad'),
    coalesce(s.operational_status='delivered' or s.status='delivered',false) or
      exists(select 1 from public.delivery_proofs p where p.shipment_id=s.id::text),
    (s.archived_at is null and coalesce(nullif(s.operational_status,''),s.status)='out_for_delivery'
      and coalesce(s.status,'') not in ('archived','cancelled','on_hold','delivered')
      and not exists(select 1 from public.delivery_proofs p where p.shipment_id=s.id::text)) is true
  from public.shipments s;

create or replace function public.gc_plan_trip(p_actor uuid,p_key uuid,p_day date,p_driver uuid,p_route text,p_stops jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  today date:=(now() at time zone 'Asia/Baghdad')::date;
  label text:=btrim(p_route); prior public.gc_trips; fp bytea; row_data record; src record;
  link uuid; destination text; source_id uuid; instruction public.gc_erbil_current_v1;
begin
  if not public.gc_trip_access(p_actor,null) then raise exception 'gc_forbidden'; end if;
  if p_key is null or p_day is null or label is null or length(label) not between 2 and 100 or p_driver is null
    or jsonb_typeof(p_stops) is distinct from 'array' or jsonb_array_length(p_stops) not between 1 and 40
    then raise exception 'gc_invalid'; end if;
  fp:=sha256(convert_to(jsonb_build_array(p_actor,p_day,p_driver,label,p_stops)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended('gc:trip:'||p_key::text,0));
  select * into prior from public.gc_trips where id=p_key;
  if found then
    if prior.fingerprint=fp then return p_key; end if;
    raise exception 'gc_conflict';
  end if;
  if p_day<today or p_day>today+90 then raise exception 'gc_invalid'; end if;
  perform 1 from public.staff where id=p_driver and is_active and role in ('delivery','driver') for share;
  if not found then raise exception 'gc_invalid'; end if;
  insert into public.gc_trips(id,day,driver,planner,route,fingerprint) values(p_key,p_day,p_driver,p_actor,label,fp);
  -- Take the source locks in stable order even if planners choose opposite routes.
  for row_data in select value v,ordinality pos from jsonb_array_elements(p_stops) with ordinality order by value->>'kind',value->>'id'
  loop
    source_id:=(row_data.v->>'id')::uuid; destination:=nullif(trim(row_data.v->>'destination'),''); link:=null;
    if source_id is null or length(destination)>120 then raise exception 'gc_invalid'; end if;
    if row_data.v->>'kind'='cargo' then
      perform 1 from public.cargo_load_items where id=source_id for update;
      select * into instruction from public.gc_erbil_current_v1 where item_id=source_id;
      if instruction.mode='hold' then raise exception 'gc_on_hold'; end if;
      if instruction.mode='pickup' then raise exception 'gc_pickup_only'; end if;
      if (row_data.v->>'instruction') is distinct from instruction.request_id::text
        or (instruction.mode='forward' and destination is distinct from instruction.city)
        then raise exception 'gc_choice_changed'; end if;
    elsif row_data.v->>'kind'='shipment' then
      perform 1 from public.shipments where id=source_id for update;
      if exists(select 1 from public.delivery_assignments where shipment_id=source_id::text and status <>'cancelled')
        then raise exception 'gc_conflict'; end if;
    else raise exception 'gc_invalid'; end if;
    select * into src from public.gc_trip_sources where kind=row_data.v->>'kind' and id=source_id and ready;
    if not found or src.reference is null or (row_data.v->>'code') is distinct from src.gc_code
      or (row_data.v->>'reference') is distinct from src.reference then raise exception 'gc_conflict'; end if;
    if src.kind='shipment' then
      link:=gen_random_uuid();
      insert into public.delivery_assignments(id,shipment_id,assigned_staff_id,status) values(link,source_id::text,p_driver,'assigned');
    end if;
    insert into public.gc_trip_stops(id,trip_id,position,item_id,shipment_id,assignment_id,reference,gc_code,customer_ref,destination,warehouse)
      values(gen_random_uuid(),p_key,row_data.pos,case when src.kind='cargo' then source_id end,
        case when src.kind='shipment' then source_id end,link,src.reference,src.gc_code,src.customer_ref,destination,src.warehouse);
  end loop;
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    select id,full_name,'trip.planned',p_key::text,jsonb_build_object('stops',jsonb_array_length(p_stops))::text from public.staff where id=p_actor;
  return p_key;
end $$;

create or replace function public.gc_trip_board(p_actor uuid,p_tab text,p_trip uuid,p_day date,p_driver uuid,p_filter text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  boss boolean:=public.gc_trip_access(p_actor,p_trip); drivers jsonb:='[]'; rows_json jsonb:='[]'; meta jsonb:='{}';
  today date:=(now() at time zone 'Asia/Baghdad')::date; q text:=lower(nullif(btrim(p_filter),''));
  page_size int:=30;
begin
  if p_tab is null or p_tab not in ('active','all','delayed','plan','detail','times') or p_page is null or p_page not between 0 and 10000
    or (p_tab='detail')<>(p_trip is not null) or length(q)>100 then raise exception 'gc_invalid'; end if;
  if not boss and (p_tab in ('plan','times') or p_driver is not null) then raise exception 'gc_forbidden'; end if;
  if boss and p_tab not in ('detail','times') then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',full_name) order by full_name,id),'[]') into drivers
      from public.staff where role in ('driver','delivery') and is_active;
  end if;
  if p_tab='plan' then
    select coalesce(jsonb_agg(to_jsonb(z)),'[]') into rows_json from (
      select s.kind,s.id,s.reference,s.gc_code,s.warehouse,s.goods,s.boxes,s.ready_at,
        r.request_id as instruction,r.city as destination
      from public.gc_trip_sources s left join public.gc_erbil_current_v1 r on s.kind='cargo' and r.item_id=s.id
      where s.ready and s.reference is not null
        and (q is null or strpos(lower(s.reference),q)>0 or strpos(lower(s.gc_code),q)>0 or strpos(lower(r.city),q)>0)
        and not exists(select 1 from public.gc_trip_stops a where a.status in ('assigned','out','delayed') and
         ((s.kind='cargo' and a.item_id=s.id) or (s.kind='shipment' and a.shipment_id=s.id)))
        and (s.kind<>'shipment' or not exists(select 1 from public.delivery_assignments a
          where a.shipment_id=s.id::text and a.status <>'cancelled'))
        order by s.ready_at,s.kind,s.id limit page_size+1 offset page_size*p_page) z;
  elsif p_tab='detail' then
    select jsonb_build_object('id',r.id,'route',r.route,'day',r.day,'driver',d.full_name,
      'position',(select jsonb_build_object('lat',e.latitude,'lng',e.longitude,'at',e.observed_at,'accuracy',e.accuracy)
        from public.gc_trip_events e where e.trip_id=r.id and e.kind='position' and e.observed_at>=now()-interval '24 hours'
        order by e.observed_at desc limit 1),
      'costs',case when boss then (select coalesce(jsonb_agg(jsonb_build_object('amount',f.amount,'currency',f.currency,
        'description',f.description,'day',f.business_day,'approved',a.approved) order by e.created_at desc),'[]')
        from public.gc_trip_events e join public.gc_finance_requests f on f.id=e.cost_request
        left join public.gc_finance_decisions a on a.request_id=f.id where e.trip_id=r.id) end)
      into meta from public.gc_trips r join public.staff d on d.id=r.driver where r.id=p_trip;
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'position',s.position,'destination',s.destination,
      'kind',coalesce(s.kind,case when s.item_id is null then 'shipment' else 'cargo' end),
      'reference',s.reference,'gc_code',s.gc_code,'warehouse',s.warehouse,'goods',s.goods,'boxes',s.boxes,
      'forward',case when s.eligible and s.state in ('assigned','out','delayed') then
        (select jsonb_build_object('recipient',a.recipient,'phone',a.phone,'city',a.city,
          'address',a.address,'customer_pays',a.customer_pays) from public.gc_erbil_current_v1 a
          where a.item_id=s.item_id and a.mode='forward' and a.customer_id is not distinct from s.customer_ref) end,
      'status',s.state,'revision',s.revision,'eligible',s.eligible,'events',(
        select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'at',e.created_at,'reason',e.reason,
          'receiver',e.receiver,'photo',e.photo is not null,'signature',e.signature is not null) order by e.created_at desc),'[]')
        from public.gc_trip_events e where e.stop_id=s.id)) order by s.position),'[]')
        into rows_json from public.gc_live_stops s where s.trip_id=p_trip;
    page_size:=40;
  elsif p_tab='times' then
    -- Include incomplete trips as a separate count, never as zero-duration trips.
    select coalesce(jsonb_agg(to_jsonb(z)),'[]') into rows_json from (
      select origin,mode,count(*) as total,
        count(*) filter(where arrived_at>=shipped_at) as arrived,
        count(*) filter(where arrived_at is null) as in_transit,
        count(*) filter(where arrived_at<shipped_at) as invalid,
        round(avg(extract(epoch from arrived_at-shipped_at)/86400) filter(where arrived_at>=shipped_at),2) as days
      from public.cargo_loads where shipped_at is not null
        and (p_day is null or (shipped_at at time zone 'Asia/Baghdad')::date between p_day-29 and p_day)
      group by origin,mode order by origin,mode limit page_size+1 offset page_size*p_page) z;
  else
    select coalesce(jsonb_agg(to_jsonb(z)),'[]') into rows_json from (
      select r.id,r.day,r.route,d.full_name as driver,count(*) as total,
        count(*) filter(where s.state in ('assigned','out','delayed')) as pending,
        count(*) filter(where s.state in ('delivered','completed_elsewhere')) as delivered,
        count(*) filter(where s.state='delayed') as delayed,count(*) filter(where s.state='returned') as returned,
        count(*) filter(where s.state='cancelled') as cancelled
      from public.gc_trips r join public.staff d on d.id=r.driver join public.gc_live_stops s on s.trip_id=r.id
      where (boss or r.driver=p_actor) and (p_driver is null or r.driver=p_driver) and (p_day is null or r.day=p_day)
      group by r.id,d.full_name
      having p_tab='all' or (p_tab='active' and bool_or(s.state in ('assigned','out','delayed')))
        or (p_tab='delayed' and bool_or(s.state='delayed' or (r.day<today and s.state in ('assigned','out'))))
      order by r.day desc,r.created_at desc,r.id limit page_size+1 offset page_size*p_page) z;
  end if;
  return jsonb_build_object('tab',p_tab,'today',today,'boss',boss,'drivers',drivers,'meta',meta,'rows',rows_json-page_size,
    'page',p_page,'more',jsonb_array_length(rows_json)>page_size);
end $$;

create or replace function public.gc_trip_update(p_actor uuid,p_key uuid,p_trip uuid,p_kind text,p_stop uuid,p_revision int,p_fields jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  trip public.gc_trips; leg public.gc_trip_stops; actor_name text; driver_name text;
  reason text:=nullif(btrim(p_fields->>'reason'),''); receiver text:=nullif(btrim(p_fields->>'receiver'),'');
  photo uuid:=(p_fields->>'photo')::uuid; signature uuid:=(p_fields->>'signature')::uuid;
  proof_path text; cost_request uuid; lat numeric; lng numeric; acc numeric; observed timestamptz;
  release_id uuid; previous text;
  parcel uuid; v_proof uuid; latest timestamptz;
begin
  perform public.gc_trip_access(p_actor,p_trip);
  select * into trip from public.gc_trips where id=p_trip for update;
  if not found then raise exception 'gc_forbidden'; end if;
  select full_name into actor_name from public.staff where id=p_actor and is_active for share;
  if not found then raise exception 'gc_forbidden'; end if;
  if p_stop is not null then
    select * into leg from public.gc_trip_stops where id=p_stop and trip_id=p_trip for update;
    if not found then raise exception 'gc_conflict'; end if;
    if leg.item_id is not null then
      perform 1 from public.cargo_load_items where id=leg.item_id for update;
    else
      perform 1 from public.shipments where id=leg.shipment_id for update;
      perform 1 from public.delivery_assignments where shipment_id=leg.shipment_id::text order by id for update;
    end if;
  end if;
  if public.gc_trip_check(p_actor,p_key,p_trip,p_kind,p_stop,p_revision,p_fields) then return p_key; end if;
  select full_name into driver_name from public.staff where id=trip.driver;
  if photo is not null then
    select path into proof_path from public.gc_evidence_intents where id=photo and actor=p_actor and subject=p_stop
      and purpose=case when p_kind='returned' then 'returned' else 'delivery' end;
    if not found then raise exception 'gc_invalid'; end if;
  end if;
  if signature is not null and not exists(select 1 from public.gc_evidence_intents
    where id=signature and actor=p_actor and subject=p_stop and purpose='signature') then raise exception 'gc_invalid'; end if;
  if p_kind='position' then
    lat:=(p_fields->>'lat')::numeric; lng:=(p_fields->>'lng')::numeric; acc:=(p_fields->>'accuracy')::numeric;
    observed:=(p_fields->>'at')::timestamptz;
    if lat is null or lng is null or acc is null or observed is null or abs(lat)>90 or abs(lng)>180 or acc<=0 or acc>5000
      or observed not between now()-interval '3 minutes' and now()+interval '30 seconds'
      then raise exception 'gc_invalid'; end if;
    select max(observed_at) into latest from public.gc_trip_events where trip_id=p_trip and kind='position';
    if observed<=latest then raise exception 'gc_conflict'; end if;
    if observed<latest+interval '15 seconds' then raise exception 'gc_rate_limit'; end if;
  elsif p_kind='cost' then
    if (p_fields->>'day')::date<trip.day or length(btrim(p_fields->>'description')) not between 2 and 120
      then raise exception 'gc_invalid'; end if;
    cost_request:=public.gc_submit_review(p_actor,p_key,'company',null,null,null,(p_fields->>'day')::date,
      'hawler',left(trip.route,48)||' · '||btrim(p_fields->>'description'),(p_fields->>'amount')::numeric,
      p_fields->>'currency',null,p_fields->>'evidence',null);
  else
    if p_kind='delivered' and leg.item_id is not null then
      -- Do not release an item flagged for inspection at the Erbil warehouse.
      for parcel in select id from public.cargo_parcels where item_id=leg.item_id order by id loop
        perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||parcel::text,0));
        if (select kind from public.gc_stock_events where depot='hawler' and parcel_id=parcel and kind<>'move'
          order by created_at desc,id limit 1) in ('damage','hold') then raise exception 'gc_blocked'; end if;
      end loop;
      -- Only after driver, route, stop, current status and evidence were checked.
      select request_id into release_id from public.gc_erbil_current_v1 where item_id=leg.item_id and mode='forward';
      if release_id is not null then
        previous:=current_setting('gc.erbil_handover',true);
        perform set_config('gc.erbil_handover',jsonb_build_object(leg.item_id::text,release_id)::text,true);
      end if;
      perform 1 from public.cargo_deliver_v1(array[leg.item_id],p_actor,driver_name,receiver,
        jsonb_build_array(jsonb_build_object('path',proof_path,'at',now())));
      if not found then raise exception 'gc_conflict'; end if;
      if release_id is not null then perform set_config('gc.erbil_handover',coalesce(previous,''),true); end if;
      insert into public.customer_notifications(customer_user_id,kind,event_key,title,body,action_url)
      select c.auth_user_id,'cargo_delivered','cargo:'||leg.item_id::text||':delivered','کاڵاکانت گەیەندران',leg.reference,'/#cargo'
        from public.customer_directory c where c.id=leg.customer_ref and c.is_active and c.auth_user_id is not null
        on conflict (customer_user_id,event_key) do nothing;
    elsif p_kind='delivered' then
      if exists(select 1 from public.delivery_assignments where shipment_id=leg.shipment_id::text
        and id<>leg.assignment_id and status not in ('delivered','cancelled'))
        then raise exception 'gc_conflict'; end if;
      -- The installed proof trigger updates the original shipment and its
      -- tracking timeline. Never copy coordinates or signatures into it.
      v_proof:=gen_random_uuid();
      insert into public.delivery_proofs(id,shipment_id,receiver_name,created_by,delivered_at)
        values(v_proof,leg.shipment_id::text,receiver,p_actor,now());
      if not exists(select 1 from public.delivery_assignments a where a.id=leg.assignment_id and a.status='delivered' and a.proof_id=v_proof)
        or not exists(select 1 from public.shipments s where s.id=leg.shipment_id and s.operational_status='delivered')
        then raise exception 'gc_conflict'; end if;
    elsif leg.assignment_id is not null then
      update public.delivery_assignments set
        status=case p_kind when 'out' then 'out_for_delivery' when 'returned' then 'cancelled'
          when 'cancelled' then 'cancelled' else status end,
        route_started_at=case when p_kind='out' then coalesce(route_started_at,now()) else route_started_at end, updated_at=now()
      where id=leg.assignment_id and shipment_id=leg.shipment_id::text and assigned_staff_id=trip.driver
        and status in ('assigned','accepted','picked_up','out_for_delivery');
      if not found and p_kind<>'cancelled' then raise exception 'gc_conflict'; end if;
    end if;
    update public.gc_trip_stops set status=p_kind,updated_at=now(),revision=revision+1 where id=p_stop;
  end if;
  insert into public.gc_trip_events(id,trip_id,stop_id,actor,kind,reason,receiver,photo,signature,latitude,longitude,accuracy,observed_at,cost_request,fingerprint)
    values(p_key,p_trip,p_stop,p_actor,p_kind,reason,receiver,photo,signature,round(lat,4),round(lng,4),acc,observed,cost_request,
      sha256(convert_to(jsonb_build_array(p_actor,p_trip,p_kind,p_stop,p_revision,p_fields)::text,'UTF8')));
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(p_actor,actor_name,'trip.'||p_kind,p_trip::text,jsonb_build_object('event',p_key,'stop',p_stop)::text);
  return p_key;
end $$;
