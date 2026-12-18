-- Subscription to future status changes only. Nothing here enrols existing
-- customers, queues historical notifications or schedules a new job.
create table public.gc_wa_consents (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customer_directory(id),
  customer_user_id uuid not null,
  consent_version text not null check(consent_version='stages-v1'),
  locale text not null check(locale in ('ckb','ar','en')),
  contact_hash bytea not null,
  needs_verified_phone boolean not null,
  granted_at timestamptz not null default clock_timestamp(),
  last_check timestamptz,
  revoked_at timestamptz
);
create unique index gc_wa_one_open on public.gc_wa_consents(customer_user_id) where revoked_at is null;
create index gc_wa_consent_customer on public.gc_wa_consents(customer_id,customer_user_id,granted_at desc);
create table public.gc_wa_progress (
  consent_id uuid not null references public.gc_wa_consents(id),
  source text not null check(source in ('shipment','cargo')),
  item_id uuid not null,
  stage text not null,
  primary key(consent_id,source,item_id)
);
alter table public.gc_wa_consents enable row level security;
alter table public.gc_wa_progress enable row level security;
revoke all on public.gc_wa_consents,public.gc_wa_progress from public,anon,authenticated,service_role;
grant select,insert on public.gc_wa_consents,public.gc_wa_progress to service_role;
grant update(last_check,revoked_at) on public.gc_wa_consents to service_role;
grant update(stage) on public.gc_wa_progress to service_role;

-- When a customer switches the channel off, the old opt-in must stay off
-- even after the channel or old phone is restored. These non-callable trigger
-- functions can only end a subscription to the old identity.
create schema gc_stage_internal;
revoke all on schema gc_stage_internal from public,anon,authenticated;
create function gc_stage_internal.end_consent() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='customer_directory' then
    update public.gc_wa_consents set revoked_at=clock_timestamp()
      where customer_id=old.id and revoked_at is null;
  else
    update public.gc_wa_consents set revoked_at=clock_timestamp()
      where customer_user_id=old.customer_user_id and revoked_at is null;
  end if;
  return null;
end;
$$;
revoke all on function gc_stage_internal.end_consent() from public,anon,authenticated;
create trigger gc_wa_contact_changed after update of auth_user_id,whatsapp_phone,phone,is_active
on public.customer_directory for each row
when (old.auth_user_id is distinct from new.auth_user_id or old.whatsapp_phone is distinct from new.whatsapp_phone
  or old.phone is distinct from new.phone or new.is_active is not true)
execute function gc_stage_internal.end_consent();
create trigger gc_wa_opted_out after update of whatsapp_enabled,customer_user_id on public.customer_notification_preferences
for each row when (new.whatsapp_enabled is not true or old.customer_user_id is distinct from new.customer_user_id)
execute function gc_stage_internal.end_consent();
create trigger gc_wa_prefs_removed after delete on public.customer_notification_preferences
for each row execute function gc_stage_internal.end_consent();

create function public.gc_wa_number(p_phone text) returns text
language sql immutable strict security invoker set search_path='' as $$
  with x as (select regexp_replace(btrim(p_phone),'[ ()-]','','g') as n)
  select case when n ~ '^07[0-9]{9}$' then '964'||substr(n,2)
    when n ~ '^(\+|00)?[1-9][0-9]{8,14}$' then regexp_replace(n,'^(\+|00)','') end from x
$$;
create function public.gc_wa_wake(p_now timestamptz,p_start time,p_end time) returns timestamptz
language sql stable security invoker set search_path='' as $$
  with x as (select p_now at time zone 'Asia/Baghdad' as local_time)
  select case
    when p_start is null and p_end is null then p_now
    when p_start is null or p_end is null or p_start=p_end then p_now+interval '1 day'
    when (p_start<p_end and local_time::time>=p_start and local_time::time<p_end)
      or (p_start>p_end and (local_time::time>=p_start or local_time::time<p_end))
      then ((local_time::date+case when local_time::time>=p_end then 1 else 0 end)+p_end) at time zone 'Asia/Baghdad'
    else p_now end from x
$$;

create view public.gc_wa_contacts with (security_invoker=true) as
select d.id as customer_id,d.auth_user_id as customer_user_id,p.whatsapp_enabled,p.quiet_hours_start,p.quiet_hours_end,
  public.gc_wa_number(coalesce(nullif(btrim(d.whatsapp_phone),''),d.phone)) as phone,
  nullif(btrim(d.whatsapp_phone),'') is null as needs_verified_phone
from public.customer_directory d
left join public.customer_notification_preferences p on p.customer_user_id=d.auth_user_id
where d.is_active and d.auth_user_id is not null
  and not exists(select 1 from public.staff s where s.id=d.auth_user_id)
  and not exists(select 1 from public.customer_directory x where x.auth_user_id=d.auth_user_id and x.id<>d.id);

-- Exclude unknown recipients, cancelled shipments and unofficial scans.
-- A load with multiple rows produces a single update for that recipient.
create view public.gc_wa_targets with (security_invoker=true) as
select t.customer_id,t.customer_user_id,t.source,t.item_id,t.reference,t.created_at,
  case
    when lower(s.status) in ('delivered','completed') then 'delivered'
    when lower(s.status)='out_for_delivery' then 'out'
    when lower(s.status) in ('arrived','arrived_erbil') then 'arrived'
    when lower(s.status)='customs' then 'customs'
    when lower(s.status) in ('at_transit_hub','arrived_hub') then 'hub'
    when lower(s.status) in ('in_transit','departed','shipped','picked_up') then 'transit'
    when lower(s.status) in ('received_origin','at_warehouse','stored','received')
      and lower(coalesce(nullif(s.origin_key,''),s.origin)) in ('dubai','uae','دوبەی','دوبی') then 'received'
    else 'none' end as stage
from public.gc_customer_targets t join public.shipments s on t.source='shipment' and t.item_id=s.id
union all
select d.id,d.auth_user_id,'cargo',l.id,l.load_code,min(i.created_at),
  case when bool_and(i.delivered_at is not null) then 'delivered'
    when bool_and(i.erbil_arrived_at is not null or i.delivered_at is not null) then 'erbil'
    when l.status in ('shipped','arrived','closed') then 'transit'
    when l.status='receiving' and l.origin='dubai' then 'received'
    else 'none' end
from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
join public.customer_directory d on d.id=i.directory_customer_id and d.is_active and d.auth_user_id is not null
group by d.id,d.auth_user_id,l.id,l.load_code,l.origin,l.status;
revoke all on public.gc_wa_contacts,public.gc_wa_targets from public,anon,authenticated;
grant select on public.gc_wa_contacts,public.gc_wa_targets to service_role;

-- Only masked settings and a fixed list of delivery states cross the customer API.
-- p_verified is supplied by Auth after verifying the session, never by the form.
create function public.gc_wa_settings(p_actor uuid,p_customer uuid,p_action text,p_prior uuid,
  p_locale text,p_digits text,p_verified text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  r public.gc_wa_contacts%rowtype;
  sub public.gc_wa_consents%rowtype;
  valid boolean;
  history jsonb;
begin
  if p_action is null or p_action not in ('get','enable','disable') then raise exception 'gc_invalid'; end if;
  if p_action<>'get' then
    perform 1 from public.customer_directory where id=p_customer and auth_user_id=p_actor and is_active for update;
    if not found then raise exception 'gc_forbidden'; end if;
  end if;
  select * into r from public.gc_wa_contacts where customer_id=p_customer and customer_user_id=p_actor;
  if not found then raise exception 'gc_forbidden'; end if;
  valid:=r.phone is not null and (not r.needs_verified_phone or public.gc_wa_number(p_verified) is not distinct from r.phone)
    and not exists(select 1 from public.gc_wa_contacts x where x.phone=r.phone and x.customer_id<>r.customer_id);
  select * into sub from public.gc_wa_consents where customer_id=p_customer and customer_user_id=p_actor
    and revoked_at is null;
  if p_action<>'get' and sub.id is distinct from p_prior then raise exception 'gc_conflict'; end if;
  if p_action='disable' then
    update public.gc_wa_consents set revoked_at=clock_timestamp() where id=sub.id and revoked_at is null;
    sub.id:=null;
  elsif p_action='enable' then
    if sub.id is not null then raise exception 'gc_conflict'; end if;
    if not valid or r.whatsapp_enabled is not true or p_digits is distinct from right(r.phone,4)
       or p_locale is null or p_locale not in ('ckb','ar','en') then raise exception 'gc_invalid'; end if;
    insert into public.gc_wa_consents(customer_id,customer_user_id,contact_hash,needs_verified_phone,consent_version,locale)
      values(p_customer,p_actor,sha256(convert_to(r.phone,'UTF8')),r.needs_verified_phone,'stages-v1',p_locale)
      returning * into sub;
    insert into public.gc_wa_progress(consent_id,source,item_id,stage)
      select sub.id,t.source,t.item_id,t.stage from public.gc_wa_targets t
      where t.customer_id=p_customer and t.customer_user_id=p_actor;
  end if;
  select coalesce(jsonb_agg(h order by h.created_at desc),'[]'::jsonb) into history from (
    select o.created_at,o.payload->>'stage' as stage,o.payload->>'source' as source,
      case when e.was_read then 'read' when e.delivered then 'delivered' when e.failed then 'failed'
        when o.status='cancelled' then 'cancelled' when o.status='failed' then 'failed'
        when e.sent then 'sent' when o.status='sent' then 'accepted' else 'pending' end as state
    from public.notification_outbox o join public.gc_wa_consents c on c.id::text=o.payload->>'consent'
    left join lateral (
      select bool_or(d.status='read') as was_read,bool_or(d.status='delivered') as delivered,
        bool_or(d.status in ('failed','rejected')) as failed,bool_or(d.status='sent') as sent
      from public.notification_delivery_events d where d.provider='whatsapp'
        and d.provider_message_id=o.provider_message_id and o.provider_message_id is not null
    ) e on true
    where c.customer_id=p_customer and c.customer_user_id=p_actor and o.customer_user_id=p_actor
      and o.channel='whatsapp' and o.event_key like 'gc-stage:%'
    order by o.created_at desc,o.id limit 12
  ) h;
  return jsonb_build_object('channel',r.whatsapp_enabled is true,'eligible',valid,
    'tail',case when valid then right(r.phone,2) end,'consent',sub.id,'locale',sub.locale,'history',history);
end;
$$;

-- Called by the existing secret-gated dispatcher. Compare each recipient's
-- latest visible status against the baseline. Never replay the whole load.
create function public.gc_wa_refresh() returns integer
language plpgsql security invoker set search_path='' as $$
declare
  c public.gc_wa_consents%rowtype;
  n integer;
  queued integer:=0;
begin
  for c in select s.* from public.gc_wa_consents s where s.revoked_at is null
    and (s.last_check is null or s.last_check<now()-interval '60 seconds')
    order by s.last_check nulls first,s.id limit 100 for update skip locked
  loop
    if not exists(select 1 from public.gc_wa_contacts d where d.customer_id=c.customer_id and d.customer_user_id=c.customer_user_id
      and d.whatsapp_enabled and d.needs_verified_phone=c.needs_verified_phone and sha256(convert_to(d.phone,'UTF8'))=c.contact_hash)
    then
      update public.gc_wa_consents set revoked_at=clock_timestamp() where id=c.id;
      continue;
    end if;
    with latest as materialized (
      select t.source,t.item_id,t.stage,t.created_at,prev.stage as before_stage
      from public.gc_wa_targets t left join public.gc_wa_progress prev
        on prev.consent_id=c.id and prev.source=t.source and prev.item_id=t.item_id
      where t.customer_id=c.customer_id and t.customer_user_id=c.customer_user_id
        and prev.stage is distinct from t.stage
    ), kept as (
      insert into public.gc_wa_progress(consent_id,source,item_id,stage)
        select c.id,source,item_id,stage from latest
      on conflict(consent_id,source,item_id) do update set stage=excluded.stage returning item_id
    )
    insert into public.notification_outbox(customer_user_id,channel,event_key,payload,status,attempts,next_attempt_at)
      select c.customer_user_id,'whatsapp','gc-stage:'||c.id||':'||source||':'||item_id||':'||stage,
        jsonb_build_object('consent',c.id,'source',source,'item',item_id,'stage',stage),'pending',0,now()
      from latest where stage<>'none' and (before_stage is not null or created_at>=c.granted_at)
    on conflict(event_key,channel) do nothing;
    get diagnostics n=row_count;
    queued:=queued+n;
    update public.gc_wa_consents set last_check=clock_timestamp() where id=c.id;
  end loop;
  return queued;
end;
$$;

-- Re-check permissions, quiet hours, recipient and current status at the last
-- possible point. Queued stage rows carry no address, message or recipient
-- name. Stale leases cannot resend an ambiguous provider request.
create function public.gc_wa_prepare(p_id uuid,p_verified text,p_enabled boolean) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  o public.notification_outbox%rowtype;
  r public.gc_wa_contacts%rowtype;
  target public.gc_wa_targets%rowtype;
  sub public.gc_wa_consents%rowtype;
  wake_up timestamptz;
  ignore_reason text;
  is_stage boolean;
  current_time_at_send timestamptz:=clock_timestamp();
begin
  select * into o from public.notification_outbox where id=p_id and channel='whatsapp' and status='processing' for update;
  if not found then return '{"result":"skip"}'::jsonb; end if;
  is_stage:=o.event_key like 'gc-stage:%';
  if nullif(btrim(o.provider_message_id),'') is not null then
    update public.notification_outbox set status='sent',sent_at=coalesce(sent_at,now()) where id=o.id;
    return '{"result":"sent"}'::jsonb;
  end if;
  if is_stage and o.provider_status='sending' then
    update public.notification_outbox set status='failed',last_error='Delivery uncertain. Review before any retry.' where id=o.id;
    return '{"result":"failed"}'::jsonb;
  end if;
  select * into r from public.gc_wa_contacts where customer_user_id=o.customer_user_id;
  if not found or r.whatsapp_enabled is not true or r.phone is null then
    ignore_reason:='channel_off';
  elsif is_stage then
    select * into sub from public.gc_wa_consents c where c.customer_user_id=o.customer_user_id
      and c.customer_id=r.customer_id and c.revoked_at is null and c.id::text=o.payload->>'consent';
    if not found or sub.contact_hash<>sha256(convert_to(r.phone,'UTF8'))
      or sub.needs_verified_phone is distinct from r.needs_verified_phone
      or (sub.needs_verified_phone and public.gc_wa_number(p_verified) is distinct from r.phone)
      or exists(select 1 from public.gc_wa_contacts x where x.phone=r.phone and x.customer_id<>r.customer_id)
    then
      ignore_reason:='consent_changed';
    elsif o.created_at<current_time_at_send-interval '2 days' then
      ignore_reason:='expired';
    else
      select * into target from public.gc_wa_targets t where t.customer_id=sub.customer_id and t.customer_user_id=sub.customer_user_id
        and t.item_id::text=o.payload->>'item' and t.source=o.payload->>'source' and t.stage=o.payload->>'stage'
        and o.event_key='gc-stage:'||sub.id||':'||t.source||':'||t.item_id||':'||t.stage and t.stage<>'none';
      if not found then ignore_reason:='outdated'; end if;
    end if;
  elsif o.event_key like 'shipment-event:%' or o.event_key like 'cargo:%' or exists(
    select 1 from public.customer_notifications n where n.customer_user_id=o.customer_user_id and n.event_key=o.event_key
      and n.kind in ('shipment_status','shipment_update','cargo_dubai_received','cargo_erbil_cartons','cargo_erbil_arrived','cargo_delivered')
  ) then
    -- Stop duplicate fanout of a stage as unstructured text. Email, SMS,
    -- in-app notifications and the separate Dubai receipt path are unchanged.
    ignore_reason:='stage_requires_subscription';
  elsif public.gc_wa_number(o.recipient) is distinct from r.phone then
    ignore_reason:='recipient_changed';
  end if;
  if ignore_reason is not null then
    update public.notification_outbox set status='cancelled',last_error=ignore_reason where id=o.id;
    return '{"result":"cancelled"}'::jsonb;
  end if;
  wake_up:=public.gc_wa_wake(current_time_at_send,r.quiet_hours_start,r.quiet_hours_end);
  if is_stage and p_enabled is not true then wake_up:=greatest(wake_up,current_time_at_send+interval '30 minutes'); end if;
  if wake_up>current_time_at_send then
    update public.notification_outbox set status='pending',next_attempt_at=wake_up,attempts=greatest(0,attempts-1) where id=o.id;
    return '{"result":"deferred"}'::jsonb;
  end if;
  if not is_stage then return '{"result":"legacy"}'::jsonb; end if;
  update public.notification_outbox set provider_status='sending' where id=o.id;
  return jsonb_build_object('result','stage','phone',r.phone,'locale',sub.locale,'stage',target.stage,'source',target.source,
    'reference',case when target.reference ~ '^[A-Za-z0-9._/-]{1,60}$' then target.reference end);
end;
$$;

create function public.gc_wa_finish(p_id uuid,p_result text,p_message text) returns text
language plpgsql security invoker set search_path='' as $$
declare
  outcome text;
begin
  if p_result is null or p_result not in ('accepted','retry','unknown','rejected')
    or (p_result='accepted' and (p_message is null or length(p_message) not between 1 and 512))
  then raise exception 'gc_invalid'; end if;
  update public.notification_outbox set
    status=case when p_result='accepted' then 'sent' when p_result='retry' and attempts<5 then 'pending' else 'failed' end,
    provider_message_id=case when p_result='accepted' then p_message end,
    provider_status=case when p_result='accepted' then 'accepted' when p_result='retry' then null else 'failed' end,
    next_attempt_at=case when p_result='retry' then now()+make_interval(mins=>greatest(5,attempts*5)) else next_attempt_at end,
    sent_at=case when p_result='accepted' then now() end,
    last_error=case when p_result='unknown' then 'Delivery uncertain. Review before any retry.'
      when p_result='retry' then 'Provider rate limit' when p_result='rejected' then 'Template rejected' end,
    updated_at=now()
  where id=p_id and channel='whatsapp' and event_key like 'gc-stage:%' and status='processing' and provider_status='sending'
  returning status into outcome;
  if outcome is null then raise exception 'gc_conflict'; end if;
  return outcome;
end;
$$;
revoke all on function public.gc_wa_number(text),public.gc_wa_wake(timestamptz,time,time),
  public.gc_wa_settings(uuid,uuid,text,uuid,text,text,text),public.gc_wa_refresh(),
  public.gc_wa_prepare(uuid,text,boolean),public.gc_wa_finish(uuid,text,text) from public,anon,authenticated;
grant execute on function public.gc_wa_number(text),public.gc_wa_wake(timestamptz,time,time),
  public.gc_wa_settings(uuid,uuid,text,uuid,text,text,text),public.gc_wa_refresh(),
  public.gc_wa_prepare(uuid,text,boolean),public.gc_wa_finish(uuid,text,text) to service_role;

-- A single server heartbeat. These flags never include tokens, the template
-- name, a sender ID, phone numbers or provider responses.
create table public.gc_wa_health (
  singleton boolean primary key default true check(singleton),
  checked_at timestamptz not null,
  provider boolean not null,
  template boolean not null,
  webhook boolean not null,
  enabled boolean not null,
  healthy boolean not null
);
alter table public.gc_wa_health enable row level security;
revoke all on public.gc_wa_health from public,anon,authenticated,service_role;
grant select,insert,update on public.gc_wa_health to service_role;
