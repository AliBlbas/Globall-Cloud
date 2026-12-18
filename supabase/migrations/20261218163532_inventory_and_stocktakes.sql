-- Branch-scoped bin history and physical counts. Neither a count nor a
-- discrepancy changes ownership, a cargo delivery status or a customer bill.
create function public.gc_depots(p_actor uuid) returns text[]
language plpgsql stable security invoker set search_path='' as $$
declare s public.staff; place text;
begin
  select * into s from public.staff where id=p_actor and is_active;
  if not found or s.role is null then raise exception 'gc_forbidden'; end if;
  if s.role in ('super_admin','admin') then return array['dubai','china','usa','hawler']; end if;
  if s.role='warehouse_uae' then return array['dubai']; end if;
  if s.role='warehouse_china' then return array['china']; end if;
  if s.role='warehouse_erbil' then return array['hawler']; end if;
  if s.role not in ('warehouse','operations') then raise exception 'gc_forbidden'; end if;
  place:=lower(trim(s.branch));
  if place='all' then return array['dubai','china','usa','hawler']; end if;
  if place='uae' then place:='dubai'; elsif place='erbil' then place:='hawler'; end if;
  if place in ('dubai','china','usa','hawler') then return array[place]; end if;
  raise exception 'gc_forbidden';
end $$;

-- An intent is recorded before uploading, so an interrupted upload can be
-- safely resumed. Paths, hashes and owner IDs are generated only on the server.
create table public.gc_evidence_intents(
  id uuid primary key,
  actor uuid not null references public.staff(id),
  purpose text not null check(purpose in ('damage','delivery','signature','returned')),
  subject uuid not null,
  sha256 text not null check(sha256~'^[a-f0-9]{64}$'),
  bytes int not null check(bytes between 100 and 1050000),
  path text not null unique check(path=(case when purpose='delivery' then 'cargo/' else '' end)||purpose||'/'||id::text||'/'||sha256||'.jpg'),
  created_at timestamptz not null default now()
);
create index gc_evidence_actor on public.gc_evidence_intents(actor,created_at desc);
create index gc_evidence_subject on public.gc_evidence_intents(subject,purpose);

create table public.gc_stock_events(
  id uuid primary key,
  parcel_id uuid not null,
  tracking text not null,
  depot text not null check(depot in ('dubai','china','usa','hawler')),
  kind text not null check(kind in ('move','damage','hold','resolved')),
  prev_bin text,
  bin text check(bin~'^[A-Z0-9][A-Z0-9./_-]{0,29}$'),
  reason text check(length(btrim(reason)) between 3 and 300),
  photo uuid unique references public.gc_evidence_intents(id),
  actor uuid not null references public.staff(id),
  created_at timestamptz not null default clock_timestamp(),
  check((kind='move' and bin is not null and photo is null) or (kind<>'move' and reason is not null and
    ((kind='damage' and photo=id) or (kind<>'damage' and photo is null)))),
  check(kind<>'damage' or photo is not null)
);
create index gc_stock_parcel on public.gc_stock_events(parcel_id,depot,created_at desc,id);
create index gc_stock_depot on public.gc_stock_events(depot,created_at desc,id);
create index gc_stock_bin_history on public.gc_stock_events(depot,parcel_id,created_at desc,id) include(bin) where kind='move';
create index gc_stock_condition_history on public.gc_stock_events(depot,parcel_id,created_at desc,id) include(kind) where kind<>'move';
create index gc_stock_actor on public.gc_stock_events(actor,created_at desc);
create index gc_inventory_current on public.cargo_parcels(kind,load_id,received_on,id) where delivered_at is null;

create table public.gc_stocktakes(
  id uuid primary key,
  depot text not null check(depot in ('dubai','china','usa','hawler')),
  kind text not null check(kind in ('carrier','sticker')),
  bin text check(bin~'^[A-Z0-9][A-Z0-9./_-]{0,29}$'),
  actor uuid not null references public.staff(id),
  created_at timestamptz not null default now()
);
create index gc_stocktakes_depot on public.gc_stocktakes(depot,created_at desc);
create index gc_stocktakes_actor on public.gc_stocktakes(actor,created_at desc);

-- Freeze the expected items at the start, including the then-current bin.
-- Courier numbers and self-printed carton stickers are different count sets.
create table public.gc_expected_units(
  stocktake_id uuid not null references public.gc_stocktakes(id),
  tracking text not null,
  parcel_id uuid not null,
  gc_code text,
  bin text,
  primary key(stocktake_id,tracking)
);
create table public.gc_counted_units(
  id uuid primary key,
  stocktake_id uuid not null references public.gc_stocktakes(id),
  tracking text not null check(tracking~'^[A-Z0-9][A-Z0-9./_-]{3,59}$'),
  actor uuid not null references public.staff(id),
  created_at timestamptz not null default clock_timestamp(),
  unique(stocktake_id,tracking)
);
create index gc_counted_actor on public.gc_counted_units(actor,created_at desc);
create table public.gc_stocktake_results(
  id uuid primary key,
  stocktake_id uuid not null unique references public.gc_stocktakes(id),
  actor uuid not null references public.staff(id),
  expected integer not null,
  matched integer not null,
  extra integer not null,
  reason text check(length(btrim(reason)) between 3 and 300),
  created_at timestamptz not null default clock_timestamp(),
  check((expected=matched and extra=0) or reason is not null)
);
create index gc_stock_result_actor on public.gc_stocktake_results(actor,created_at desc);

alter table public.gc_evidence_intents enable row level security;
alter table public.gc_stock_events enable row level security;
alter table public.gc_stocktakes enable row level security;
alter table public.gc_expected_units enable row level security;
alter table public.gc_counted_units enable row level security;
alter table public.gc_stocktake_results enable row level security;
revoke all on public.gc_evidence_intents,public.gc_stock_events,public.gc_stocktakes,public.gc_expected_units,
  public.gc_counted_units,public.gc_stocktake_results from public,anon,authenticated,service_role;
grant select,insert on public.gc_evidence_intents,public.gc_stock_events,public.gc_stocktakes,public.gc_expected_units,
  public.gc_counted_units,public.gc_stocktake_results to service_role;
create policy evidence_backend on public.gc_evidence_intents to service_role using(true) with check(true);
create policy stock_backend on public.gc_stock_events to service_role using(true) with check(true);
create policy stocktakes_backend on public.gc_stocktakes to service_role using(true) with check(true);
create policy expected_backend on public.gc_expected_units to service_role using(true) with check(true);
create policy counted_backend on public.gc_counted_units to service_role using(true) with check(true);
create policy results_backend on public.gc_stocktake_results to service_role using(true) with check(true);

-- Stock requires evidence of receipt. An arrived truck alone does not prove
-- that every parcel is in Erbil. Missing arrival scans remain in warehouse flags.
create view public.gc_in_depot with (security_invoker=true) as
select p.id as parcel_id,p.tracking_number as tracking,p.kind,coalesce(p.gc_code,i.gc_code) as gc_code,
  p.load_id,l.load_code,l.origin,l.mode,
  case when p.erbil_scanned_at is not null or i.erbil_arrived_at is not null then 'hawler' else l.origin end as depot,
  coalesce((coalesce(p.erbil_scanned_at,i.erbil_arrived_at) at time zone 'Asia/Baghdad')::date,
    p.received_on,(p.created_at at time zone 'Asia/Baghdad')::date) as received
from public.cargo_parcels p join public.cargo_loads l on l.id=p.load_id
join public.cargo_load_items i on i.id=p.item_id and i.load_id=p.load_id
where p.delivered_at is null and i.delivered_at is null and l.status<>'closed'
  and (l.status='receiving' or p.erbil_scanned_at is not null or i.erbil_arrived_at is not null);

create view public.gc_current_inventory with (security_invoker=true) as
select d.*,m.bin,m.id as movement_id,k.id as condition_id,
  case when k.kind in ('damage','hold') then k.kind end as condition,
  (now() at time zone 'Asia/Baghdad')::date-d.received as days
from public.gc_in_depot d
left join lateral(select e.id,e.bin from public.gc_stock_events e
  where e.parcel_id=d.parcel_id and e.depot=d.depot and e.kind='move'
  order by e.created_at desc,e.id limit 1) m on true
left join lateral(select e.id,e.kind from public.gc_stock_events e
  where e.parcel_id=d.parcel_id and e.depot=d.depot and e.kind<>'move'
  order by e.created_at desc,e.id limit 1) k on true;
revoke all on public.gc_in_depot,public.gc_current_inventory from public,anon,authenticated;
grant select on public.gc_in_depot,public.gc_current_inventory to service_role;

create function public.gc_stock_write(p_actor uuid,p_id uuid,p_depot text,p_parcel uuid,p_kind text,p_bin text,
  p_reason text,p_move uuid,p_condition uuid,p_photo uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare permits text[]:=public.gc_depots(p_actor); prior public.gc_stock_events; v record;
  loc text:=nullif(upper(btrim(p_bin)),''); note text:=nullif(btrim(p_reason),'');
begin
  if (p_depot=any(permits)) is not true then raise exception 'gc_forbidden'; end if;
  if p_kind is null or p_kind not in ('move','damage','hold','resolved') or p_id is null or p_parcel is null
    or (p_kind='damage') is distinct from (p_photo is not null)
    or (p_kind='move' and (loc is null or loc!~'^[A-Z0-9][A-Z0-9./_-]{0,29}$'))
    or (p_kind<>'move' and (note is null or loc is not null)) or length(note) not between 3 and 300
    then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:stock:'||p_parcel::text,0));
  select * into prior from public.gc_stock_events where id=p_id;
  if found then
    if prior.actor=p_actor and prior.depot=p_depot and prior.kind=p_kind and prior.parcel_id=p_parcel
       and (p_kind<>'move' or prior.bin=loc) and prior.reason is not distinct from note and prior.photo is not distinct from p_photo
       then return p_id; end if;
    raise exception 'gc_conflict';
  end if;
  select * into v from public.gc_current_inventory where parcel_id=p_parcel and depot=p_depot;
  if not found then raise exception 'gc_not_in_stock'; end if;
  if v.movement_id is distinct from p_move or v.condition_id is distinct from p_condition or (p_kind='move' and v.bin=loc)
    or (p_kind='resolved' and v.condition is null) or (v.condition='damage' and p_kind='hold') then raise exception 'gc_conflict'; end if;
  if p_photo is not null and (p_id<>p_photo or not exists(select 1 from public.gc_evidence_intents f
      where f.id=p_photo and f.subject=p_parcel and f.purpose='damage' and f.actor=p_actor))
    then raise exception 'gc_invalid'; end if;
  insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,prev_bin,bin,reason,photo,actor)
    values(p_id,p_parcel,v.tracking,p_depot,p_kind,v.bin,case when p_kind='move' then loc else v.bin end,note,p_photo,p_actor);
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    select id,full_name,'stock.'||p_kind,p_parcel::text,jsonb_build_object('depot',p_depot,'event',p_id)::text
    from public.staff where id=p_actor;
  return p_id;
end $$;

create function public.gc_stock_totals(p_id uuid)
returns table(expected integer, matched integer, missing integer, extra integer, total integer)
language sql stable security invoker set search_path='' as $$
  with e as (select count(*)::int as n from public.gc_expected_units where stocktake_id=p_id),
  c as (select count(*)::int as n,count(x.tracking)::int as hit
    from public.gc_counted_units u left join public.gc_expected_units x using(stocktake_id,tracking)
    where u.stocktake_id=p_id)
  select e.n,c.hit,e.n-c.hit,c.n-c.hit,c.n from e,c
$$;

create function public.gc_stocktake_action(p_actor uuid,p_key uuid,p_action text,p_depot text,p_id uuid,
  p_kind text,p_bin text,p_tracking text,p_reason text,p_total integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  permits text[]:=public.gc_depots(p_actor); s public.gc_stocktakes; done public.gc_stocktake_results;
  v record; staff_name text; n int; hit boolean; dup boolean;
  loc text:=nullif(upper(trim(p_bin)),''); note text:=nullif(btrim(p_reason),''); code text:=upper(btrim(p_tracking));
begin
  if (p_depot=any(permits)) is not true then raise exception 'gc_forbidden'; end if;
  if p_key is null or p_id is null or p_action is null or p_action not in ('begin','scan','finish') then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:count:'||p_id::text,0));
  select full_name into staff_name from public.staff where id=p_actor;
  select * into s from public.gc_stocktakes where id=p_id and depot=p_depot;
  if p_action='begin' then
    if p_key<>p_id or p_kind is null or p_kind not in ('carrier','sticker') or loc!~'^[A-Z0-9][A-Z0-9./_-]{0,29}$'
      then raise exception 'gc_invalid'; end if;
    if s.id is not null then
      if s.actor<>p_actor or s.kind<>p_kind or s.bin is distinct from loc then raise exception 'gc_conflict'; end if;
    else
      insert into public.gc_stocktakes(id,depot,kind,bin,actor) values(p_id,p_depot,p_kind,loc,p_actor);
      if loc is null then
        insert into public.gc_expected_units(stocktake_id,tracking,parcel_id,gc_code,bin)
          select p_id,d.tracking,d.parcel_id,d.gc_code,m.bin from public.gc_in_depot d
          left join (select distinct on (parcel_id) parcel_id,bin from public.gc_stock_events
            where depot=p_depot and kind='move' order by parcel_id,created_at desc,id) m on m.parcel_id=d.parcel_id
          where d.depot=p_depot and d.kind=p_kind;
      else
        insert into public.gc_expected_units(stocktake_id,tracking,parcel_id,gc_code,bin)
          select p_id,tracking,parcel_id,gc_code,bin from public.gc_current_inventory
          where depot=p_depot and kind=p_kind and bin=loc;
      end if;
      get diagnostics n=row_count;
      insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
        values(p_actor,staff_name,'stock.begin',p_id::text,jsonb_build_object('depot',p_depot,'kind',p_kind,'expected',n)::text);
    end if;
    return jsonb_build_object('saved',p_key,'run',p_id);
  end if;
  if s.id is null then raise exception 'gc_forbidden'; end if;
  select * into done from public.gc_stocktake_results where stocktake_id=p_id;
  if found then
    if p_action='finish' and done.actor=p_actor and done.id=p_key and done.reason is not distinct from note
       and done.extra+done.matched=p_total then return jsonb_build_object('saved',p_key); end if;
    raise exception 'gc_count_closed';
  end if;
  if p_action='scan' then
    if code is null or code!~'^[A-Z0-9][A-Z0-9./_-]{3,59}$' then raise exception 'gc_invalid'; end if;
    insert into public.gc_counted_units(id,stocktake_id,tracking,actor) values(p_key,p_id,code,p_actor)
      on conflict(stocktake_id,tracking) do nothing;
    dup:=not found;
    -- An extra code does not grant access to a different branch's customers.
    select exists(select 1 from public.gc_expected_units where stocktake_id=p_id and tracking=code) into hit;
    return jsonb_build_object('saved',p_key,'tracking',code,'match',hit,'duplicate',dup);
  end if;
  if p_actor<>s.actor and not exists(select 1 from public.staff where id=p_actor and role in ('admin','super_admin') and is_active)
    then raise exception 'gc_forbidden'; end if;
  select * into v from public.gc_stock_totals(p_id);
  if v.total is distinct from p_total then raise exception 'gc_conflict'; end if;
  if (v.missing+v.extra>0 and note is null) or length(note) not between 3 and 300 then raise exception 'gc_reason_required'; end if;
  insert into public.gc_stocktake_results(id,stocktake_id,actor,expected,matched,extra,reason)
    values(p_key,p_id,p_actor,v.expected,v.matched,v.extra,note);
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(p_actor,staff_name,'stock.finish',p_id::text,to_jsonb(v)::text);
  return jsonb_build_object('saved',p_key,'totals',to_jsonb(v));
end $$;

create function public.gc_stock_board(p_actor uuid,p_depot text,p_kind text,p_tab text,p_match text,
  p_bin text,p_days integer,p_session uuid,p_unit uuid,p_page integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  permits text[]:=public.gc_depots(p_actor); depot_key text:=coalesce(p_depot,permits[1]); off_n int:=p_page*30;
  filter_code text:=nullif(upper(btrim(p_match)),''); loc text:=nullif(upper(btrim(p_bin)),'');
  rr jsonb; meta jsonb:='{}'; chosen public.gc_stocktakes; unit record;
begin
  if (depot_key=any(permits)) is not true then raise exception 'gc_forbidden'; end if;
  if p_page is null or p_page not between 0 and 100000 or p_kind is null or p_kind not in ('carrier','sticker')
    or p_days is null or p_days not between 1 and 3650 or length(filter_code)>60 or length(loc)>30 then raise exception 'gc_invalid'; end if;
  if p_tab in ('stock','old','no_bin','issues','unclaimed') then
    -- Most searches here are a scanned tracking number. Check its unique
    -- index before attempting a broader GC or load-code search. Exact matches
    -- take precedence only within the selected branch and identifier type.
    if filter_code is not null then
      select * into unit from public.gc_current_inventory d where d.tracking=filter_code
        and d.depot=depot_key and d.kind=p_kind and (loc is null or d.bin=loc);
      if found then
        return jsonb_build_object('tab',p_tab,'depot',depot_key,'depots',permits,'kind',p_kind,
          'page',p_page,'days',p_days,'more',false,
          'meta',jsonb_build_object('total',1,'old',coalesce((unit.days>=p_days)::int,0),
            'no_bin',(unit.bin is null)::int,'issues',(unit.condition is not null)::int,'unclaimed',(unit.gc_code is null)::int),
          'rows',case when p_page=0 and (p_tab='stock' or (p_tab='old' and unit.days>=p_days)
             or (p_tab='no_bin' and unit.bin is null) or (p_tab='issues' and unit.condition is not null)
             or (p_tab='unclaimed' and unit.gc_code is null)) then jsonb_build_array(to_jsonb(unit)) else '[]'::jsonb end);
      end if;
    end if;
    -- For the whole depot, fetch each move and exception history once.
    with bins as (
      select distinct on (parcel_id) parcel_id,bin,id from public.gc_stock_events
       where depot=depot_key and kind='move' order by parcel_id,created_at desc,id
    ), flags as (
      select distinct on (parcel_id) parcel_id,kind,id from public.gc_stock_events
       where depot=depot_key and kind<>'move' order by parcel_id,created_at desc,id
    ), state as materialized (
      select d.*,b.bin,b.id as movement_id,k.id as condition_id,
        case when k.kind in ('damage','hold') then k.kind end as condition,
        (now() at time zone 'Asia/Baghdad')::date-d.received as days
      from public.gc_in_depot d left join bins b using(parcel_id) left join flags k using(parcel_id)
      where d.depot=depot_key and d.kind=p_kind
        and (loc is null or b.bin=loc) and (filter_code is null or d.gc_code=filter_code or upper(d.load_code)=filter_code)
    ), stats as (
      select count(*) as total,count(*) filter(where days>=p_days) as old,
        count(*) filter(where bin is null) as no_bin,count(*) filter(where condition is not null) as issues,
        count(*) filter(where gc_code is null) as unclaimed from state
    ), displayed as (
      select * from state where p_tab='stock' or (p_tab='old' and days>=p_days) or
        (p_tab='no_bin' and bin is null) or (p_tab='issues' and condition is not null) or
        (p_tab='unclaimed' and gc_code is null)
      order by received,tracking limit 31 offset off_n
    ) select to_jsonb(stats),(select jsonb_agg(to_jsonb(displayed)) from displayed) into meta,rr from stats;
  elsif p_tab='unit' then
    select * into unit from public.gc_current_inventory where parcel_id=p_unit and depot=depot_key;
    if not found then raise exception 'gc_not_in_stock'; end if;
    meta:=to_jsonb(unit);
    select jsonb_agg(to_jsonb(t)) into rr from (
      select e.id,e.kind,e.prev_bin,e.bin,e.reason,e.photo is not null as has_photo,e.created_at,s.full_name
      from public.gc_stock_events e join public.staff s on s.id=e.actor where e.parcel_id=p_unit and e.depot=depot_key
      order by e.created_at desc,e.id limit 31 offset off_n
    ) t;
  elsif p_tab='log' then
    select jsonb_agg(to_jsonb(t)) into rr from (
      select e.id,e.tracking,e.kind,e.prev_bin,e.bin,e.reason,e.photo is not null as has_photo,e.created_at,s.full_name
      from public.gc_stock_events e join public.staff s on s.id=e.actor
      where e.depot=depot_key and (filter_code is null or e.tracking=filter_code)
      order by e.created_at desc,e.id limit 31 offset off_n
    ) t;
  elsif p_tab='sessions' then
    select jsonb_agg(to_jsonb(t)) into rr from (
      select j.id,j.created_at,j.bin,j.kind,s.full_name,z.created_at as closed_at,z.expected,z.matched,z.extra
      from public.gc_stocktakes j join public.staff s on s.id=j.actor left join public.gc_stocktake_results z on z.stocktake_id=j.id
      where j.depot=depot_key and j.kind=p_kind order by (z.id is null) desc,j.created_at desc,j.id limit 31 offset off_n
    ) t;
  elsif p_tab in ('count','missing','extra','matched') then
    select * into chosen from public.gc_stocktakes where id=p_session and depot=depot_key;
    if not found then raise exception 'gc_forbidden'; end if;
    select to_jsonb(agg)||jsonb_build_object('id',chosen.id,'kind',chosen.kind,'bin',chosen.bin,'started',chosen.created_at,
      'closed',z.created_at,'note',z.reason,'can_finish',z.id is null and (chosen.actor=p_actor or exists(
        select 1 from public.staff s where s.id=p_actor and s.role in ('super_admin','admin'))))
      into meta from public.gc_stock_totals(p_session) agg left join public.gc_stocktake_results z on z.stocktake_id=p_session;
    if p_tab='missing' then
      select jsonb_agg(to_jsonb(t)) into rr from (
        select e.tracking,e.gc_code,e.bin from public.gc_expected_units e where e.stocktake_id=p_session
          and not exists(select 1 from public.gc_counted_units u where u.stocktake_id=p_session and u.tracking=e.tracking)
        order by e.tracking limit 31 offset off_n
      ) t;
    else
      select jsonb_agg(to_jsonb(t)) into rr from (
        select u.tracking,e.gc_code,e.bin,u.created_at,e.tracking is not null as matched,s.full_name
        from public.gc_counted_units u left join public.gc_expected_units e using(stocktake_id,tracking)
          join public.staff s on s.id=u.actor
        where u.stocktake_id=p_session and (p_tab='count' or (e.tracking is null)=(p_tab='extra'))
        order by u.created_at desc,u.id limit 31 offset off_n
      ) t;
    end if;
  else raise exception 'gc_invalid'; end if;
  return jsonb_build_object('tab',p_tab,'depot',depot_key,'depots',permits,'meta',meta,'kind',p_kind,
    'page',p_page,'days',p_days,'rows',coalesce(rr-30,'[]'::jsonb),'more',coalesce(jsonb_array_length(rr)>30,false));
end $$;

revoke all on function public.gc_depots(uuid),public.gc_stock_totals(uuid),
 public.gc_stock_write(uuid,uuid,text,uuid,text,text,text,uuid,uuid,uuid),
 public.gc_stocktake_action(uuid,uuid,text,text,uuid,text,text,text,text,integer),
 public.gc_stock_board(uuid,text,text,text,text,text,integer,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.gc_depots(uuid),public.gc_stock_totals(uuid),
 public.gc_stock_write(uuid,uuid,text,uuid,text,text,text,uuid,uuid,uuid),
 public.gc_stocktake_action(uuid,uuid,text,text,uuid,text,text,text,text,integer),
 public.gc_stock_board(uuid,text,text,text,text,text,integer,uuid,uuid,integer) to service_role;
