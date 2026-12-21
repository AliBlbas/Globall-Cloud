-- One row per customer and load. The clock starts at the first physical
-- receipt. Editing a choice does not reset it. An intentional hold is not late.
create function public.gc_erbil_staff_v1(p_actor uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select coalesce('hawler'=any(public.gc_depots(p_actor)),false) and exists(
    select 1 from public.staff where id=p_actor and is_active and active is not false
      and (role<>'warehouse_erbil' or lower(btrim(branch)) in ('all','hawler','erbil')))
$$;
revoke all on function public.gc_erbil_staff_v1(uuid) from public,anon,authenticated;
grant execute on function public.gc_erbil_staff_v1(uuid) to service_role;

-- A carrier taking custody and the recipient accepting the goods are different events.
-- One shipping receipt per current approved request (including combined loads).
-- Retain each previous booking on return. A new dispatch requires a fresh choice.
create table public.gc_iraq_shipments (
  id uuid primary key references public.gc_evidence_intents(id),
  request_id uuid not null unique references public.gc_erbil_requests(id),
  actor uuid not null references public.staff(id),
  carrier text not null check(length(btrim(carrier)) between 2 and 80 and carrier!~'[[:cntrl:]]'),
  tracking text not null check(tracking~'^[A-Z0-9][A-Z0-9._/-]{2,63}$'),
  fingerprint bytea not null,
  sent_at timestamptz not null default clock_timestamp()
);
create unique index gc_iraq_waybill on public.gc_iraq_shipments(lower(btrim(carrier)),tracking);
create index gc_iraq_dispatch_actor on public.gc_iraq_shipments(actor,sent_at desc);
create index gc_iraq_dispatch_day on public.gc_iraq_shipments(sent_at);

create table public.gc_iraq_results (
  id uuid primary key references public.gc_evidence_intents(id),
  shipment_id uuid not null references public.gc_iraq_shipments(id),
  actor uuid not null references public.staff(id),
  state text not null check(state in ('delivered','returned')),
  note text not null check(length(btrim(note)) between 2 and 120 and note!~'[[:cntrl:]]'),
  fingerprint bytea not null,
  finished_at timestamptz not null default clock_timestamp(),
  unique(id,shipment_id)
);
create index gc_iraq_result_by_shipment on public.gc_iraq_results(shipment_id,finished_at);
create index gc_iraq_result_by_actor on public.gc_iraq_results(actor,finished_at);
create index gc_iraq_result_day on public.gc_iraq_results(finished_at);
create table public.gc_iraq_members (
  shipment_id uuid not null references public.gc_iraq_shipments(id),
  item_id uuid not null references public.cargo_load_items(id),
  result_id uuid,
  primary key(shipment_id,item_id),
  foreign key(result_id,shipment_id) references public.gc_iraq_results(id,shipment_id)
);
create unique index gc_iraq_custody on public.gc_iraq_members(item_id) where result_id is null;
create index gc_iraq_item_history on public.gc_iraq_members(item_id,shipment_id);
create index gc_iraq_outcome on public.gc_iraq_members(result_id,shipment_id) where result_id is not null;
alter table public.gc_iraq_shipments enable row level security;
alter table public.gc_iraq_members enable row level security;
alter table public.gc_iraq_results enable row level security;
revoke all on public.gc_iraq_shipments,public.gc_iraq_members,public.gc_iraq_results from public,anon,authenticated,service_role;
grant select,insert on public.gc_iraq_shipments,public.gc_iraq_members,public.gc_iraq_results to service_role;
grant update(result_id) on public.gc_iraq_members to service_role;
create policy iraq_bookings_server on public.gc_iraq_shipments to service_role using(true) with check(true);
create policy iraq_members_server on public.gc_iraq_members to service_role using(true) with check(true);
create policy iraq_results_server on public.gc_iraq_results to service_role using(true) with check(true);

-- Linked to the current request. Neither evidence paths nor a recipient's contact are projected.
create view public.gc_erbil_portal_v1 with (security_invoker=true) as
 select c.item_id,c.customer_id,c.mode,c.request_id,c.created_at,
   s.id as shipment,s.carrier,s.tracking,s.sent_at,
   case when s.id is not null then coalesce(r.state,'carrier') end as transit,r.finished_at
 from public.gc_erbil_current_v1 c
 left join public.gc_iraq_members m on m.item_id=c.item_id and exists(
    select 1 from public.gc_iraq_shipments x where x.id=m.shipment_id and x.request_id=c.request_id)
 left join public.gc_iraq_shipments s on s.id=m.shipment_id
 left join public.gc_iraq_results r on r.id=m.result_id;
revoke all on public.gc_erbil_portal_v1 from public,anon,authenticated;
grant select on public.gc_erbil_portal_v1 to service_role;

-- No recipient, phone, street or private staff notes in list results.
create view public.gc_erbil_followup_v1 with (security_invoker=true) as
with batch as (
  select b.item_id,b.customer_label,b.gc_code,b.goods,b.lines,b.load_code,b.origin,b.expected,b.scanned,
    b.present_at,b.ready,b.assigned,b.request_id,b.held,b.held_at,b.customer_id,
    greatest(0,floor(extract(epoch from (statement_timestamp()-b.present_at))/86400)::int) as age_days,
    max(b.present_at) filter(where not b.held and not b.assigned) over(partition by b.customer_id) as latest
  from public.gc_erbil_batches_v1 b
), choices as (
  select b.item_id,b.customer_label,b.gc_code,b.goods,b.lines,b.load_code,b.origin,b.expected,b.scanned,
    b.present_at,b.ready,b.assigned,b.age_days,coalesce(r.mode,case when b.held then 'hold' else 'waiting' end) as mode,
    r.city,r.source,r.created_at,r.combined,p.transit,p.carrier,p.tracking,p.sent_at,p.finished_at,
    (b.held and b.customer_id is not null and b.latest>b.held_at) is true as next_arrived
  from batch b left join public.gc_erbil_requests r on r.id=b.request_id
  left join public.gc_erbil_portal_v1 p on p.item_id=b.item_id and p.request_id=b.request_id
)
select c.*, case when assigned then null
    when transit='returned' then 'returned'
    when next_arrived then 'new_load'
    when mode='hold' then null
    when not ready and age_days>=3 then 'unfinished'
    when mode='forward' and ready then 'unsent'
    when age_days>=3 and mode='waiting' then 'undecided'
    when age_days>=3 and mode='pickup' then 'uncollected'
  end as attention
from choices c;
revoke all on public.gc_erbil_followup_v1 from public,anon,authenticated,service_role;
grant select on public.gc_erbil_followup_v1 to service_role;

create function public.gc_erbil_board_v2(p_actor uuid,p_tab text,p_city text,p_find text,p_skip int,p_days int)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; q text:=lower(nullif(trim(p_find),''));
begin
  if public.gc_erbil_staff_v1(p_actor) is not true then raise exception 'gc_forbidden';end if;
  if p_tab is null or p_tab not in ('all','waiting','pickup','hold','forward','next','review','unsent','carrier','returned')
    or length(q)>100 or length(p_city)>42 or p_days is null or p_days not in (0,3,7,14)
    or p_skip is null or p_skip not between 0 and 1000000 then raise exception 'gc_invalid';end if;
  with listed as materialized (select * from public.gc_erbil_followup_v1),
  scoped as (
    select a.* from listed a
    where (p_tab='all' or (a.mode=p_tab and a.transit is null) or a.transit=p_tab or (p_tab='next' and next_arrived)
        or (p_tab='review' and attention is not null) or (p_tab='unsent' and attention='unsent'))
      and (nullif(p_city,'') is null or p_city=a.city)
      and (q is null or strpos(lower(a.customer_label),q)>0 or strpos(lower(a.load_code),q)>0
        or strpos(lower(a.city),q)>0 or strpos(lower(a.carrier),q)>0 or strpos(lower(a.tracking),q)>0
        or strpos(translate(lower(a.gc_code),' -',''),translate(q,' -',''))>0)
  ), matches as (select * from scoped where age_days>=p_days)
  select jsonb_build_object('total',(select count(*) from matches),'skip',p_skip,'tab',p_tab,'days',p_days,
    'ages',(select jsonb_build_object('0',count(*),'3',count(*) filter(where age_days>=3),
      '7',count(*) filter(where age_days>=7),'14',count(*) filter(where age_days>=14)) from scoped),
    'counts',jsonb_build_object('all',count(*),'waiting',count(*) filter(where mode='waiting'),
      'carrier',count(*) filter(where transit='carrier'),'returned',count(*) filter(where transit='returned'),
      'forward',count(*) filter(where mode='forward' and transit is null),'pickup',count(*) filter(where mode='pickup'),
      'hold',count(*) filter(where mode='hold'),'next',count(*) filter(where next_arrived),
      'review',count(attention),'unsent',count(*) filter(where attention='unsent')),
    'cities',coalesce((select jsonb_agg(distinct city order by city) from listed where city is not null),'[]'),
    'rows',coalesce((select jsonb_agg(to_jsonb(m) order by (attention is null),present_at,item_id)
      from (select * from matches order by (attention is null),present_at,item_id limit 20 offset p_skip) m),'[]'))
  into result from listed;
  return result;
end $$;
revoke all on function public.gc_erbil_board_v2(uuid,text,text,text,int,int) from public,anon,authenticated;
grant execute on function public.gc_erbil_board_v2(uuid,text,text,text,int,int) to service_role;

-- The Erbil overview and alerts need only a number. No contacts or lists are prefetched.
create function public.gc_erbil_attention_v1(p_actor uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if public.gc_erbil_staff_v1(p_actor) is not true then raise exception 'gc_forbidden';end if;
  return (select jsonb_build_object('review',count(attention)) from public.gc_erbil_followup_v1);
end $$;
revoke all on function public.gc_erbil_attention_v1(uuid) from public,anon,authenticated;
grant execute on function public.gc_erbil_attention_v1(uuid) to service_role;
