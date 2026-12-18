-- The same membership rules as customer-self. No access by a guessed GC,
-- phone or tracking string. Only identifiers and transit information are
-- projected for shared shipments, never the other recipients' details.
create view public.gc_customer_targets with (security_invoker=true) as
with members as (
  select s.id,s.directory_customer_id as customer_id from public.shipments s where s.directory_customer_id is not null
  union
  select s.id,d.id from public.shipments s join public.customer_directory d on d.auth_user_id=s.customer_user_id
    where s.directory_customer_id is null
  union
  select m.shipment_id,m.customer_directory_id from public.shipment_customer_links m
  union
  select i.shipment_id,i.customer_directory_id from public.shipment_cargo_items i
)
select d.id as customer_id,d.auth_user_id as customer_user_id,'shipment'::text as source,s.id as item_id,
  coalesce(nullif(s.tracking_id,''),s.tracking_number) as reference,t.eta_day,t.days_left,t.estimated,t.reason,
  (s.created_at at time zone 'UTC') as created_at
from members m join public.customer_directory d on d.id=m.customer_id
join public.shipments s on s.id=m.id
left join public.gc_transit_board t on t.id=s.id and t.kind='shipment'
where d.is_active and d.auth_user_id is not null and s.archived_at is null
  and lower(coalesce(s.status,'')) not in ('cancelled','canceled','void')
union all
select d.id,d.auth_user_id,'cargo',i.id,l.load_code,t.eta_day,t.days_left,t.estimated,t.reason,i.created_at
from public.cargo_load_items i join public.customer_directory d on d.id=i.directory_customer_id
join public.cargo_loads l on l.id=i.load_id
left join public.gc_transit_board t on t.id=i.load_id and t.kind='load'
  and i.delivered_at is null and i.erbil_arrived_at is null
where d.is_active and d.auth_user_id is not null
union all
select d.id,d.auth_user_id,'prealert',a.id,a.tracking_number,null,null,null,null,a.created_at
from public.cargo_prealerts a join public.customer_directory d on d.id=a.directory_customer_id
where d.is_active and d.auth_user_id is not null and a.status in ('waiting','received');

create table public.gc_cases (
  id uuid primary key,
  case_no text not null default ('CS-'||upper(left(replace(gen_random_uuid()::text,'-',''),12))) unique,
  customer_id uuid not null references public.customer_directory(id),
  customer_user_id uuid not null,
  source text not null check(source in ('shipment','cargo','prealert','unlisted')),
  item_id uuid,
  reference text not null check(length(reference) between 1 and 150),
  kind text not null check(kind in ('missing','damaged','short')),
  status text not null default 'opened' check(status in ('opened','reviewing','needs_info','resolved','closed')),
  revision integer not null default 1 check(revision>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((source='unlisted')=(item_id is null))
);
create unique index gc_case_open on public.gc_cases
  (customer_id,customer_user_id,source,coalesce(item_id::text,upper(reference)),kind)
  where status<>'closed';
create index gc_cases_customer on public.gc_cases(customer_id,customer_user_id,updated_at desc);
create index gc_cases_queue on public.gc_cases(status,updated_at desc);
create table public.gc_case_changes (
  id uuid primary key,
  case_id uuid not null references public.gc_cases(id),
  revision integer not null,
  sender text not null check(sender in ('staff','customer')),
  actor uuid not null,
  status text not null check(status in ('opened','reviewing','needs_info','resolved','closed')),
  message text not null check(length(btrim(message)) between 1 and 1500),
  created_at timestamptz not null default now(),
  unique(case_id,revision)
);
create index gc_case_changes_actor on public.gc_case_changes(actor,created_at desc);
alter table public.gc_cases enable row level security;
alter table public.gc_case_changes enable row level security;
create policy gc_cases_service on public.gc_cases to service_role using(true) with check(true);
create policy gc_changes_service on public.gc_case_changes to service_role using(true) with check(true);
revoke all on public.gc_cases,public.gc_case_changes,public.gc_customer_targets from public,anon,authenticated,service_role;
grant select on public.gc_customer_targets to service_role;
grant select,insert on public.gc_cases,public.gc_case_changes to service_role;
grant update(status,revision,updated_at) on public.gc_cases to service_role;

-- Each write is atomic. Retries carry one key and concurrent updates have
-- to match the revision the responder actually read. Staff can only write a
-- customer-visible update. Case notes never enter activity logs or outbound mail.
create function public.gc_case_write(
  p_actor uuid,p_customer uuid,p_key uuid,p_case uuid,p_revision integer,p_source text,p_item uuid,
  p_reference text,p_kind text,p_status text,p_message text
) returns uuid language plpgsql security invoker set search_path=''
as $$
declare
  who text;
  sender_role text;
  title text;
  desired text;
  v_case public.gc_cases;
  old_event public.gc_case_changes;
  msg text:=btrim(p_message);
begin
  if p_customer is null then
    select full_name into who from public.staff where id=p_actor and role in ('admin','super_admin') and is_active;
    if not found or p_case is null then raise exception 'gc_forbidden'; end if;
    sender_role:='staff';
  else
    if not exists(select 1 from public.customer_directory where id=p_customer and auth_user_id=p_actor and is_active)
      or exists(select 1 from public.staff where id=p_actor)
    then raise exception 'gc_forbidden'; end if;
    sender_role:='customer';
  end if;
  if p_key is null or msg is null or length(msg) not between 1 and 1500 then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('case-key:'||p_key::text,0));
  select * into old_event from public.gc_case_changes where id=p_key;
  if found then
    select * into v_case from public.gc_cases where id=old_event.case_id;
    if old_event.actor=p_actor and old_event.sender=sender_role and old_event.message=msg
      and old_event.case_id=coalesce(p_case,p_key) and old_event.revision=p_revision+1
      and (sender_role='staff' or (v_case.customer_id=p_customer and v_case.customer_user_id=p_actor))
      and (p_case is not null or (v_case.kind=p_kind and v_case.source=p_source and v_case.item_id is not distinct from p_item
          and (p_source<>'unlisted' or v_case.reference=upper(btrim(p_reference)))))
      and (old_event.status=p_status or (p_status='reply' and old_event.status='reviewing'))
    then return old_event.case_id; end if;
    raise exception 'gc_conflict';
  end if;
  if sender_role='customer' then
    perform pg_advisory_xact_lock(hashtextextended('case-customer:'||p_actor::text,0));
    if (select count(*) from public.gc_case_changes where actor=p_actor and created_at>now()-interval '1 hour')>=30
       or (p_case is null and (select count(*) from public.gc_cases where customer_id=p_customer
         and created_at>now()-interval '1 day')>=12)
    then raise exception 'gc_rate_limit'; end if;
  end if;
  if p_case is null then
    if p_revision is distinct from 0 or p_status is distinct from 'opened' or p_kind is null
       or p_kind not in ('missing','damaged','short') or length(msg)<5 then raise exception 'gc_invalid'; end if;
    if p_source='unlisted' then
      title:=upper(btrim(p_reference));
      if p_item is not null or title is null or title !~ '^[A-Z0-9][A-Z0-9 ./_-]{3,59}$' then raise exception 'gc_invalid'; end if;
    else
      select coalesce(nullif(t.reference,''),left(t.item_id::text,12)) into title
      from public.gc_customer_targets t where t.customer_id=p_customer and t.customer_user_id=p_actor
        and t.item_id=p_item and t.source=p_source;
      if not found then raise exception 'gc_forbidden'; end if;
    end if;
    insert into public.gc_cases(id,customer_id,customer_user_id,source,item_id,reference,kind)
      values(p_key,p_customer,p_actor,p_source,p_item,left(title,150),p_kind) returning * into v_case;
  else
    select * into v_case from public.gc_cases where id=p_case for update;
    if not found or (sender_role='customer' and (v_case.customer_id<>p_customer or v_case.customer_user_id<>p_actor))
      then raise exception 'gc_forbidden'; end if;
    if v_case.revision is distinct from p_revision or v_case.status='closed' then raise exception 'gc_conflict'; end if;
    if sender_role='customer' then
      if p_status='closed' and v_case.status='resolved' then desired:='closed';
      elsif p_status='reply' then desired:='reviewing';
      else raise exception 'gc_invalid'; end if;
    elsif p_status in ('reviewing','needs_info','resolved') then desired:=p_status;
    else raise exception 'gc_invalid'; end if;
    update public.gc_cases set status=desired,revision=revision+1,updated_at=now()
      where id=p_case returning * into v_case;
  end if;
  insert into public.gc_case_changes(id,case_id,revision,sender,actor,status,message)
    values(p_key,v_case.id,v_case.revision,sender_role,p_actor,v_case.status,msg);
  if sender_role='staff' then
    insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(p_actor,who,'service.case_update',v_case.id::text,
      jsonb_build_object('revision',v_case.revision,'status',v_case.status)::text);
  end if;
  return v_case.id;
end;
$$;
revoke all on function public.gc_case_write(uuid,uuid,uuid,uuid,integer,text,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.gc_case_write(uuid,uuid,uuid,uuid,integer,text,uuid,text,text,text,text) to service_role;
