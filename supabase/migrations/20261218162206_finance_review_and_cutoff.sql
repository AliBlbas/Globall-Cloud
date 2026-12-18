-- Financial review is initiated by a verified person. No financial row is
-- assigned, charged, counted or locked by installation.
create table public.gc_finance_requests (
  id uuid primary key,
  kind text not null check(kind in ('reconcile','expense','company')),
  staff_id uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  cash_id uuid references public.ledger_cash_entries(id),
  load_id uuid references public.cargo_loads(id),
  cost_id uuid references public.company_cost_entries(id),
  business_day date not null,
  branch text,
  description text not null check(length(btrim(description)) between 2 and 180),
  currency text not null check(currency in ('IQD','USD','AED','CNY')),
  amount numeric(20,2) not null check(amount>0 and amount<100000000000000 and (currency<>'IQD' or trunc(amount)=amount)),
  units_per_usd numeric(18,6) check(units_per_usd>0 and units_per_usd<=10000000),
  evidence text check(length(btrim(evidence)) between 4 and 300),
  source_version text,
  check(case kind
    when 'expense' then load_id is not null and cash_id is null and units_per_usd is not null
    when 'company' then load_id is null and cash_id is null and cost_id is null and evidence is not null and branch is not null
    when 'reconcile' then cash_id is not null and load_id is null and cost_id is null and units_per_usd is not null
      and source_version is not null and evidence is not null and branch is not null
    else false end)
);
create index gc_finance_requests_staff on public.gc_finance_requests(staff_id,created_at desc);
create index gc_finance_requests_cash on public.gc_finance_requests(cash_id) where cash_id is not null;
create index gc_finance_requests_cost on public.gc_finance_requests(cost_id) where cost_id is not null;
create index gc_finance_requests_load on public.gc_finance_requests(load_id) where load_id is not null;
create index gc_finance_requests_created on public.gc_finance_requests(created_at desc,id);

create table public.gc_finance_decisions (
  id uuid primary key,
  request_id uuid not null unique references public.gc_finance_requests(id),
  approved boolean not null,
  reviewer uuid not null references public.staff(id),
  reason text not null check(length(btrim(reason)) between 4 and 300),
  created_at timestamptz not null default now()
);
create index gc_finance_reviewers on public.gc_finance_decisions(reviewer,created_at desc);

-- Each reopening records the original close ID and reason. Only the latest
-- locked month can be reopened. Original snapshots remain available forever.
create table public.gc_cash_periods (
  id uuid primary key,
  through_day date not null,
  reopens uuid unique references public.gc_cash_periods(id),
  snapshot jsonb not null,
  reason text not null check(length(btrim(reason)) between 4 and 300),
  staff_id uuid not null references public.staff(id),
  created_at timestamptz not null default now()
);
create index gc_cash_periods_day on public.gc_cash_periods(through_day desc);
create index gc_cash_periods_staff on public.gc_cash_periods(staff_id,created_at desc);

alter table public.gc_finance_requests enable row level security;
alter table public.gc_finance_decisions enable row level security;
alter table public.gc_cash_periods enable row level security;
revoke all on public.gc_finance_requests,public.gc_finance_decisions,public.gc_cash_periods from public,anon,authenticated,service_role;
grant select on public.gc_finance_requests,public.gc_finance_decisions,public.gc_cash_periods to service_role;
create policy gc_requests_read on public.gc_finance_requests for select to service_role using(true);
create policy gc_decisions_read on public.gc_finance_decisions for select to service_role using(true);
create policy gc_cash_periods_read on public.gc_cash_periods for select to service_role using(true);

create function public.gc_cash_lock_day() returns date
language sql stable security invoker set search_path='' as $$
  select max(c.through_day) from public.gc_cash_periods c where c.reopens is null
    and not exists(select 1 from public.gc_cash_periods r where r.reopens=c.id);
$$;

-- The same lock serializes posting, counting and changes to the cutoff.
-- Check both the old and the new day to prevent moving an entry over it.
create function public.gc_guard_cash_period() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  cutoff date; before_day date; after_day date;
begin
  perform pg_advisory_xact_lock(hashtextextended('gc:cash-cutoff',0));
  cutoff := public.gc_cash_lock_day();
  if cutoff is not null then
    if tg_op<>'INSERT' then
      if tg_table_name='gc_cash_counts' then before_day:=old.business_day; else before_day:=old.entry_date; end if;
      if before_day is null or before_day<=cutoff then raise exception 'gc_period_locked'; end if;
    end if;
    if tg_op<>'DELETE' then
      if tg_table_name='gc_cash_counts' then after_day:=new.business_day; else after_day:=new.entry_date; end if;
      if after_day is null or after_day<=cutoff then raise exception 'gc_period_locked'; end if;
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.gc_guard_cash_period() from public,anon,authenticated,service_role;
create trigger gc_period_entries before insert or update or delete on public.ledger_cash_entries
  for each row execute function public.gc_guard_cash_period();
create trigger gc_period_counts before insert or update or delete on public.gc_cash_counts
  for each row execute function public.gc_guard_cash_period();

-- Snapshot the cash ledger and useful context for a month end. The lock
-- covers the cash book and the count sheets. Other reports are informational.
create function public.gc_month_check(p_day date) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare start_day date; cutoff date; facts jsonb; checks jsonb; missing int; unresolved bigint; pending bigint;
begin
  start_day:=date_trunc('month',p_day)::date;
  if p_day is null or p_day<>(start_day+interval '1 month - 1 day')::date or p_day<'1900-01-01'
    or p_day>'2199-12-31' then raise exception 'gc_invalid'; end if;
  cutoff:=public.gc_cash_lock_day();
  select count(*) into unresolved from public.ledger_cash_entries where branch is null and (entry_date is null or entry_date<=p_day);
  select count(*) into pending from public.gc_finance_requests q where q.business_day<=p_day
    and not exists(select 1 from public.gc_finance_decisions d where d.request_id=q.id);
  with tabs as (
    select s.*,exists(select 1 from public.ledger_cash_entries c
      where c.branch=s.branch and c.currency=s.currency and c.entry_date<=p_day) as used
    from public.gc_cash_snapshot(p_day) s
  )
  select jsonb_agg(to_jsonb(t) order by t.branch,t.currency),
    count(*) filter(where t.used and (t.counted is null or t.stale or t.difference<>0))
    into checks,missing from tabs t;
  facts:=jsonb_build_object('start',start_day,'through',p_day,'cutoff',cutoff,'cash',checks,
    'unassigned',unresolved,'checks_needed',missing,'pending',pending,
    'past',p_day<(now() at time zone 'Asia/Baghdad')::date,
    'ready',p_day<(now() at time zone 'Asia/Baghdad')::date and (cutoff is null or p_day>cutoff)
      and unresolved=0 and missing=0 and pending=0,
    'book',public.gc_period_totals(start_day,p_day));
  return facts||jsonb_build_object('version',md5(facts::text));
end $$;

create function public.gc_change_cash_lock(p_actor uuid,p_key uuid,p_day date,p_reopens uuid,p_version text,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare who public.staff; old_event public.gc_cash_periods; current_check jsonb; note text:=nullif(btrim(p_reason),'');
begin
  select * into who from public.staff where id=p_actor and is_active and role='super_admin';
  if not found then raise exception 'gc_forbidden'; end if;
  if p_key is null or note is null or length(note) not between 4 and 300 then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:cash-cutoff',0));
  select * into old_event from public.gc_cash_periods where id=p_key;
  if found then
    if old_event.through_day=p_day and old_event.reopens is not distinct from p_reopens
      and old_event.staff_id=p_actor and old_event.reason=note then return p_key; end if;
    raise exception 'gc_conflict';
  end if;
  current_check:=public.gc_month_check(p_day);
  if (current_check->>'version') is distinct from p_version then raise exception 'gc_conflict'; end if;
  if p_reopens is null then
    if (current_check->>'ready')::boolean is not true then raise exception 'gc_missing_checks'; end if;
  else
    if p_day is distinct from public.gc_cash_lock_day() or not exists(
      select 1 from public.gc_cash_periods c where c.id=p_reopens and c.through_day=p_day and c.reopens is null
      and not exists(select 1 from public.gc_cash_periods r where r.reopens=c.id))
      then raise exception 'gc_conflict'; end if;
  end if;
  insert into public.gc_cash_periods(id,through_day,reopens,snapshot,reason,staff_id)
    values(p_key,p_day,p_reopens,current_check,note,p_actor);
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(p_actor,who.full_name,case when p_reopens is null then 'finance.lock_cash' else 'finance.reopen_cash' end,
       p_key::text,jsonb_build_object('through',p_day,'reopens',p_reopens)::text);
  return p_key;
end $$;

-- Decisions are separate rows so a submitted amount cannot be edited before
-- approval. Preserve the original ledger row identity and source reference.
create function public.gc_submit_review(p_actor uuid,p_key uuid,p_kind text,p_cash uuid,p_load uuid,p_cost uuid,
  p_day date,p_branch text,p_description text,p_amount numeric,p_currency text,p_units numeric,p_evidence text,p_version text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  who public.staff; prior public.gc_finance_requests; cash public.ledger_cash_entries; cost public.company_cost_entries;
  note text:=nullif(btrim(p_evidence),''); descr text:=nullif(btrim(p_description),'');
  today date:=(now() at time zone 'Asia/Baghdad')::date;
  src text; business_date date:=coalesce(p_day,today);
begin
  select * into who from public.staff where id=p_actor and is_active and role in ('super_admin','admin','accountant','finance');
  if not found or (who.role='finance' and p_kind='expense') then raise exception 'gc_forbidden'; end if;
  if p_key is null or p_kind is null or p_kind not in ('reconcile','expense','company')
    or p_amount is null or p_amount<=0 or p_amount>=100000000000000 or p_amount<>round(p_amount,case when p_currency='IQD' then 0 else 2 end)
    or p_currency is null or p_currency not in ('USD','IQD','AED','CNY') or (note is not null and length(note) not between 4 and 300)
    or (p_kind<>'expense' and note is null) or (p_kind<>'reconcile' and (descr is null or length(descr) not between 2 and 180))
    or (p_kind<>'company' and (p_units is null or p_units<=0 or p_units>10000000 or p_units<>round(p_units,6)
      or (p_currency='USD' and p_units<>1))) then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:cash-cutoff',0));
  select * into prior from public.gc_finance_requests where id=p_key;
  if found then
    if prior.staff_id=p_actor and prior.kind=p_kind and prior.cash_id is not distinct from p_cash
       and prior.load_id is not distinct from p_load and prior.cost_id is not distinct from p_cost and prior.amount=p_amount
       and prior.currency=p_currency and prior.branch is not distinct from p_branch and prior.units_per_usd is not distinct from p_units
       and prior.evidence is not distinct from note and (p_kind<>'company' or prior.business_day=p_day)
       and (case when p_kind='reconcile' then prior.source_version=p_version else prior.description=descr end)
       then return p_key; end if;
    raise exception 'gc_conflict';
  end if;

  if p_kind='reconcile' then
    if p_load is not null or p_cost is not null or p_cash is null or p_branch is null or
      not ((p_branch='hawler' and p_currency in ('USD','IQD')) or (p_branch='dubai' and p_currency in ('USD','AED')))
      or round(1/p_units,10)<=0 or 1/p_units>=10000000000 then raise exception 'gc_invalid'; end if;
    select * into cash from public.ledger_cash_entries where id=p_cash and branch is null;
    if not found or cash.amount<>p_amount or cash.currency<>p_currency or cash.entry_date is null or cash.source_ref is null
       or cash.recorded_by is not null or cash.fx_rate_to_usd is not null
       or md5(to_jsonb(cash)::text) is distinct from p_version then raise exception 'gc_conflict'; end if;
    src:=p_version; business_date:=cash.entry_date; descr:=cash.direction;
  elsif p_kind='expense' then
    if p_cash is not null or p_branch is not null or p_load is null or p_day is not null then raise exception 'gc_invalid'; end if;
    perform 1 from public.cargo_loads where id=p_load and status<>'closed' for update;
    if not found then raise exception 'gc_load_closed'; end if;
    if p_cost is not null then
      select * into cost from public.company_cost_entries where id=p_cost;
      if not found or cost.amount is distinct from p_amount or cost.currency is distinct from p_currency
        or exists(select 1 from public.gc_load_expenses where company_cost_id=p_cost) then raise exception 'gc_conflict'; end if;
      src:=md5(to_jsonb(cost)::text);
    end if;
  else
    if p_cash is not null or p_cost is not null or p_load is not null or p_day is null or p_units is not null
      or p_branch is null or p_branch not in ('hawler','dubai','china','usa') then raise exception 'gc_invalid'; end if;
  end if;
  if business_date>today or business_date<'1900-01-01' then raise exception 'gc_invalid'; end if;
  if business_date<=public.gc_cash_lock_day() then raise exception 'gc_period_locked'; end if;
  if exists(select 1 from public.gc_finance_requests f
    left join public.gc_finance_decisions d on d.request_id=f.id
    where (d.id is null or d.approved) and
      (f.cash_id=p_cash or f.cost_id=p_cost or (p_kind='company' and f.kind='company' and lower(f.evidence)=lower(note) and f.branch=p_branch)))
    then raise exception 'gc_conflict'; end if;
  insert into public.gc_finance_requests(id,kind,staff_id,cash_id,load_id,cost_id,business_day,branch,description,
    currency,amount,units_per_usd,evidence,source_version)
  values(p_key,p_kind,p_actor,p_cash,p_load,p_cost,business_date,p_branch,descr,p_currency,p_amount,p_units,note,src);
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(p_actor,who.full_name,'finance.request',p_key::text,jsonb_build_object('kind',p_kind)::text);
  return p_key;
end $$;

alter function public.gc_add_load_expense(uuid,uuid,uuid,uuid,text,numeric,text,numeric)
  rename to gc_post_reviewed_expense;
revoke all on function public.gc_post_reviewed_expense(uuid,uuid,uuid,uuid,text,numeric,text,numeric)
  from public,anon,authenticated,service_role;

-- Older open tabs submit through the same queue during a rolling deployment.
create function public.gc_add_load_expense(p_actor uuid,p_id uuid,p_load uuid,p_cost uuid,p_description text,
  p_amount numeric,p_currency text,p_rate numeric)
returns uuid language sql security invoker set search_path='' as $$
  select public.gc_submit_review(p_actor,p_id,'expense',null,p_load,p_cost,null,null,p_description,
    p_amount,p_currency,p_rate,null,null);
$$;
revoke all on function public.gc_add_load_expense(uuid,uuid,uuid,uuid,text,numeric,text,numeric) from public,anon,authenticated;
grant execute on function public.gc_add_load_expense(uuid,uuid,uuid,uuid,text,numeric,text,numeric) to service_role;

create function public.gc_decide_review(p_actor uuid,p_key uuid,p_request uuid,p_approve boolean,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  who public.staff; q public.gc_finance_requests; prior public.gc_finance_decisions;
  note text:=nullif(btrim(p_reason),'');
begin
  select * into who from public.staff where id=p_actor and is_active and role in ('super_admin','admin');
  if not found then raise exception 'gc_forbidden'; end if;
  if p_key is null or p_request is null or p_approve is null or note is null or length(note) not between 4 and 300
    then raise exception 'gc_invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('gc:cash-cutoff',0));
  select * into q from public.gc_finance_requests where id=p_request;
  if not found then raise exception 'gc_conflict'; end if;
  if q.staff_id=p_actor or (q.kind='reconcile' and who.role<>'super_admin') then raise exception 'gc_forbidden'; end if;
  select * into prior from public.gc_finance_decisions where request_id=p_request or id=p_key;
  if found then
    if prior.id=p_key and prior.request_id=p_request and prior.approved=p_approve
      and prior.reason=note and prior.reviewer=p_actor then return p_key; end if;
    raise exception 'gc_conflict';
  end if;
  if p_approve then
    if not exists(select 1 from public.staff where id=q.staff_id and is_active and role in ('super_admin','admin','accountant','finance'))
      then raise exception 'gc_conflict'; end if;
    if q.business_day<=public.gc_cash_lock_day() then raise exception 'gc_period_locked'; end if;
    if q.kind='reconcile' then
      -- One-way fill of the missing attributes only after an independent owner
      -- attests to the source and the original row still matches the preview.
      update public.ledger_cash_entries e set branch=q.branch,fx_rate_to_usd=round(1/q.units_per_usd,10),recorded_by=q.staff_id
      where e.id=q.cash_id and e.branch is null and e.recorded_by is null and e.fx_rate_to_usd is null
        and e.amount=q.amount and e.currency=q.currency and e.entry_date=q.business_day and md5(to_jsonb(e)::text)=q.source_version;
      if not found then raise exception 'gc_conflict'; end if;
    elsif q.kind='expense' then
      if q.cost_id is not null then
        perform 1 from public.company_cost_entries c where c.id=q.cost_id and md5(to_jsonb(c)::text)=q.source_version for share;
        if not found then raise exception 'gc_conflict'; end if;
      end if;
      perform public.gc_post_reviewed_expense(q.staff_id,q.id,q.load_id,q.cost_id,q.description,q.amount,q.currency,q.units_per_usd);
    elsif q.kind='company' then
      insert into public.company_cost_entries(id,category,description,branch,amount,currency,recorded_by,occurred_at)
      values(q.id,'operating',q.description,q.branch,q.amount,q.currency,q.staff_id,
        (q.business_day+time '12:00') at time zone 'Asia/Baghdad');
    end if;
  end if;
  insert into public.gc_finance_decisions(id,request_id,reviewer,approved,reason) values(p_key,q.id,p_actor,p_approve,note);
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(p_actor,who.full_name,case when p_approve then 'finance.approve' else 'finance.decline' end,q.id::text,
      jsonb_build_object('kind',q.kind,'decision',p_key)::text);
  return p_key;
end $$;

-- Report actual omissions per line. Carrier costs are checked only when a
-- final invoice is absent. A zero rate is a valid, explicit business choice.
create view public.gc_cost_gaps with (security_invoker=true) as
with details as (
  select i.id,i.load_id,l.load_code,l.origin,l.mode,l.status,i.gc_code,i.customer_label,i.item_type,i.billing_unit,
    (case when i.billing_unit='cbm' then i.cbm else i.weight_kg end) is null as quantity_missing,
    i.rate_usd_per_kg is null as price_missing,
    l.final_cost_usd is null and coalesce((l.carrier_rates->>i.item_type) !~ '^[0-9]+([.][0-9]+)?$',true)
      and c.carrier_usd_per_kg is null as carrier_missing
  from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
  left join public.cargo_rate_card c on c.item_type=i.item_type and c.origin=l.origin and c.mode=l.mode
)
select * from details where quantity_missing or price_missing or carrier_missing;
revoke all on public.gc_cost_gaps from public,anon,authenticated,service_role;
grant select on public.gc_cost_gaps to service_role;

create function public.gc_finance_review(p_actor uuid,p_tab text,p_page int,p_day date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  who public.staff; rows_out jsonb; summary jsonb:='{}'; offset_n int:=p_page*25; today date:=(now() at time zone 'Asia/Baghdad')::date;
begin
  select * into who from public.staff where id=p_actor and is_active and role in ('super_admin','admin','finance','accountant');
  if not found then raise exception 'gc_forbidden'; end if;
  if p_page is null or p_page not between 0 and 10000 then raise exception 'gc_invalid'; end if;
  if p_tab in ('pending','history') then
    select jsonb_agg(to_jsonb(t)) into rows_out from (
      select f.id,f.kind,f.amount,f.currency,f.description,f.units_per_usd,f.branch,f.evidence,f.business_day,
        f.created_at,s.full_name as author,l.load_code,c.source_ref as reference,cc.description as linked,
        f.cost_id is not null as company_link,d.approved,d.reason,d.created_at as reviewed_at,r.full_name as reviewer,
        d.id is null and f.staff_id<>p_actor and (who.role='super_admin' or (who.role='admin' and f.kind<>'reconcile')) as can_decide
      from public.gc_finance_requests f join public.staff s on s.id=f.staff_id
      left join public.gc_finance_decisions d on d.request_id=f.id
      left join public.staff r on r.id=d.reviewer left join public.cargo_loads l on l.id=f.load_id
      left join public.ledger_cash_entries c on c.id=f.cash_id left join public.company_cost_entries cc on cc.id=f.cost_id
      where (d.id is null)=(p_tab='pending')
      order by coalesce(d.created_at,f.created_at) desc,f.id limit 26 offset offset_n
    ) t;
  elsif p_tab='reconcile' then
    select jsonb_agg(to_jsonb(t)) into rows_out from (
      select e.id,e.entry_date,e.direction,e.source_ref,e.note,e.amount,e.currency,md5(to_jsonb(e)::text) as version,
        e.source_ref is not null and e.recorded_by is null and e.fx_rate_to_usd is null and e.entry_date is not null and
        not exists(select 1 from public.gc_finance_requests q where q.cash_id=e.id and
          not exists(select 1 from public.gc_finance_decisions d where d.request_id=q.id and d.approved=false)) as eligible
      from public.ledger_cash_entries e where e.branch is null order by e.entry_date,e.created_at,e.id limit 26 offset offset_n
    ) t;
  elsif p_tab='gaps' then
    select jsonb_agg(to_jsonb(t)) into rows_out from (
      select * from public.gc_cost_gaps order by (status='closed') desc,load_code,gc_code,id limit 26 offset offset_n
    ) t;
  elsif p_tab='month' then
    summary:=public.gc_month_check(p_day);
    select jsonb_agg(to_jsonb(t)) into rows_out from (
      select c.id,c.through_day,c.created_at,s.full_name,c.reopens,c.reason,
        c.through_day=(summary->>'cutoff')::date and c.reopens is null and not exists(
          select 1 from public.gc_cash_periods e where e.reopens=c.id) as latest,
        case when c.through_day=p_day and c.reopens is null then c.snapshot->'cash' end as snapshot
      from public.gc_cash_periods c join public.staff s on s.id=c.staff_id
      order by c.created_at desc,c.id limit 26 offset offset_n
    ) t;
  elsif p_tab='margins' then
    if p_day is null or p_day<'1900-01-01' or p_day>'2199-12-31' then raise exception 'gc_invalid'; end if;
    select jsonb_agg(to_jsonb(t)) into rows_out from (
      select origin,mode,count(*) as loads,sum(billed) as billed,
        case when count(net)=count(*) then sum(carrier) end as carrier,sum(expenses) as expenses,
        sum(allocated) as linked,count(*)-count(net) as incomplete,
        case when count(net)=count(*) then sum(net) end as net
      from public.gc_load_results where status='closed'
        and closed_at>=date_trunc('month',p_day::timestamp) at time zone 'Asia/Baghdad'
        and closed_at<(date_trunc('month',p_day::timestamp)+interval '1 month') at time zone 'Asia/Baghdad'
      group by origin,mode order by origin,mode
    ) t;
    summary:=jsonb_build_object('active',coalesce((select jsonb_agg(to_jsonb(t)) from (
      select origin,mode,count(*) as loads,count(*)-count(net) as incomplete,
        case when count(net)=count(*) then sum(net) end as net
      from public.gc_load_results where status<>'closed' group by origin,mode order by origin,mode
    ) t),'[]'));
  elsif p_tab='loans' then
    select jsonb_agg(to_jsonb(t)) into rows_out from (
      select side,party,entry_date,today-entry_date as days,amount_usd,amount_iqd,amount_aed,reference
      from public.ledger_loans where status='open' order by entry_date,id limit 26 offset offset_n
    ) t;
    summary:=jsonb_build_object('totals',coalesce((select jsonb_agg(to_jsonb(t)) from (
      select side,count(*) as n,coalesce(sum(amount_iqd),0) as iqd,coalesce(sum(amount_usd),0) as usd,
        coalesce(sum(amount_aed),0) as aed,count(*) filter(where entry_date is null) as undated
      from public.ledger_loans where status='open' group by side order by side
    ) t),'[]'));
  elsif p_tab<>'company' or p_tab is null then raise exception 'gc_invalid';
  end if;
  return jsonb_build_object('summary',summary,'rows',coalesce(rows_out-25,'[]'::jsonb),
    'more',coalesce(jsonb_array_length(rows_out)>25,false),'page',p_page,'tab',p_tab,'checked_at',now(),
    'counters',jsonb_build_object(
      'pending',(select count(*) from public.gc_finance_requests r where not exists(
        select 1 from public.gc_finance_decisions d where d.request_id=r.id)),
      'unassigned',(select count(*) from public.ledger_cash_entries where branch is null),
      'gaps',(select count(*) from public.gc_cost_gaps),
      'loans',(select count(*) from public.ledger_loans where status='open'),
      'locked',public.gc_cash_lock_day()));
end $$;

revoke all on function public.gc_cash_lock_day(),public.gc_month_check(date),
  public.gc_change_cash_lock(uuid,uuid,date,uuid,text,text),
  public.gc_submit_review(uuid,uuid,text,uuid,uuid,uuid,date,text,text,numeric,text,numeric,text,text),
  public.gc_decide_review(uuid,uuid,uuid,boolean,text),
  public.gc_finance_review(uuid,text,integer,date) from public,anon,authenticated;
grant execute on function public.gc_cash_lock_day(),public.gc_month_check(date),
  public.gc_change_cash_lock(uuid,uuid,date,uuid,text,text),
  public.gc_submit_review(uuid,uuid,text,uuid,uuid,uuid,date,text,text,numeric,text,numeric,text,text),
  public.gc_decide_review(uuid,uuid,uuid,boolean,text),
  public.gc_finance_review(uuid,text,integer,date) to service_role;
