-- One transaction for the live USD/IQD quotation. The exchange rate on a
-- shipment, receipt or cash entry is a separate, historical snapshot.
set local lock_timeout = '3s';
alter table public.exchange_rates
  add column if not exists market_set_at timestamptz,
  add column if not exists market_published_at timestamptz,
  add column if not exists market_checked_at timestamptz,
  add column if not exists erbil_sell_100 numeric,
  add column if not exists erbil_read_at timestamptz;

create or replace function public.gc_apply_usd_iqd(
  p_rate numeric, p_source text, p_actor uuid default null,
  p_note text default null, p_expected uuid default null,
  p_set_at timestamptz default null, p_published_at timestamptz default null,
  p_erbil_sell_100 numeric default null, p_erbil_at timestamptz default null,
  p_resume boolean default false
) returns jsonb
language plpgsql security invoker set search_path = pg_catalog, public, pg_temp
as $$
declare
  prior public.exchange_rates%rowtype;
  saved public.exchange_rates%rowtype;
  at_time timestamptz;
  day_here date;
  actor_name text;
  actor_role text;
  manual boolean := p_source = 'manual:fixed';
  n integer;
  note text := nullif(btrim(p_note),'');
begin
  if p_source is null or p_source not in ('auto:TNFX/IQD','manual:fixed')
     or p_rate is null or p_rate not between 500 and 9999.99 or round(p_rate,2) <> p_rate
     or length(note) > 120 then
    raise exception 'Invalid USD/IQD rate' using errcode = '22023';
  end if;
  if p_actor is not null then
    select full_name, role into actor_name, actor_role from public.staff
      where id = p_actor and is_active is true;
    if actor_role is null or actor_role not in ('super_admin','admin','accountant') then
      raise exception 'FX permission required' using errcode = '42501';
    end if;
  elsif manual or p_resume then
    raise exception 'FX permission required' using errcode = '42501';
  end if;
  if manual and (p_set_at is not null or p_published_at is not null or p_erbil_sell_100 is not null
      or p_erbil_at is not null or p_resume) then
    raise exception 'Invalid manual quotation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('globall:USD/IQD',0));
  at_time := clock_timestamp();
  day_here := (at_time at time zone 'Asia/Baghdad')::date;
  select * into prior from public.exchange_rates
    where base_currency='USD' and quote_currency='IQD' and is_active
    order by created_at desc nulls last, id desc limit 1 for update;
  if p_expected is not null and prior.id is distinct from p_expected then
    raise exception 'FX quote changed' using errcode = 'P0001';
  end if;
  if not manual then
    -- Only an explicit staff decision against the currently displayed row
    -- can end a manual hold. A late worker must not undo that decision.
    if prior.source = 'manual:fixed' and not (coalesce(p_resume,false) and p_expected is not null) then
      return jsonb_build_object('applied',false,'changed',false,'reason','manual','row',to_jsonb(prior));
    end if;
    if p_set_at is null or p_published_at is null or not isfinite(p_set_at) or not isfinite(p_published_at)
       or p_set_at > p_published_at + interval '15 minutes'
       or p_published_at not between at_time - interval '36 hours' and at_time + interval '15 minutes'
       or p_set_at > at_time + interval '15 minutes'
       or (p_erbil_sell_100 is null) <> (p_erbil_at is null)
       or (p_erbil_sell_100 is not null and (p_erbil_sell_100 not between 50000 and 999999
          or p_erbil_sell_100 <> round(p_erbil_sell_100)
          or p_erbil_at not between at_time - interval '24 hours' and at_time + interval '15 minutes')) then
      raise exception 'Invalid market timestamp or unit' using errcode = '22023';
    end if;
    if prior.source = p_source and (p_set_at < prior.market_set_at or p_published_at < prior.market_published_at
        or (p_set_at = prior.market_set_at and prior.usd_to_iqd is distinct from p_rate)) then
      raise exception 'FX quote changed' using errcode = 'P0001';
    end if;
    if prior.usd_to_iqd > 0 and abs(p_rate / prior.usd_to_iqd - 1) > 0.15
        and (p_actor is null or p_expected is null or not coalesce(p_resume,false)) then
      raise exception 'FX change needs review' using errcode = 'P0001';
    end if;
  end if;
  select count(*) into n from public.exchange_rates
    where base_currency='USD' and quote_currency='IQD' and is_active;
  if n = 1 and prior.rate = p_rate and prior.usd_to_iqd = p_rate
       and prior.source = p_source and prior.effective_to is null and prior.effective_from <= day_here
       and (not manual or prior.source_note is not distinct from note)
       and exists(select 1 from public.app_settings where key='usd_iqd_rate' and value=p_rate) then
    if not manual then
      update public.exchange_rates set market_checked_at=at_time, market_set_at=p_set_at,
        market_published_at=p_published_at, erbil_sell_100=p_erbil_sell_100, erbil_read_at=p_erbil_at
        where id=prior.id returning * into prior;
    end if;
    return jsonb_build_object('applied',true,'changed',false,'row',to_jsonb(prior));
  end if;
  update public.exchange_rates set is_active=false, effective_to=day_here, updated_at=at_time
    where base_currency='USD' and quote_currency='IQD' and is_active;
  insert into public.exchange_rates (base_currency,quote_currency,usd_to_iqd,rate,source,
    source_note,effective_on,effective_from,is_active,updated_by,created_at,updated_at,
    market_set_at,market_published_at,market_checked_at,erbil_sell_100,erbil_read_at)
  values ('USD','IQD',p_rate,p_rate,p_source,case when manual then note end,
    day_here,day_here,true,p_actor,at_time at time zone 'UTC',at_time,p_set_at,p_published_at,
    case when not manual then at_time end,p_erbil_sell_100,p_erbil_at)
    returning * into saved;
  insert into public.app_settings(key,value,updated_by,updated_at)
    values ('usd_iqd_rate',p_rate,p_actor,at_time) on conflict (key) do update
    set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values (p_actor,coalesce(actor_name,'FX worker'),
      case when manual then 'exchange_rate.update' else 'exchange_rate.auto_update' end,
      saved.id::text,jsonb_build_object('usd_to_iqd',p_rate,'source',p_source,
        'previous_id',prior.id,'previous_rate',prior.usd_to_iqd,'retired_count',n,
        'provider_updated_at',p_set_at,'worker',p_actor is null)::text);
  return jsonb_build_object('applied',true,'changed',true,'row',to_jsonb(saved));
end
$$;

revoke all on function public.gc_apply_usd_iqd(numeric,text,uuid,text,uuid,timestamptz,timestamptz,numeric,timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.gc_apply_usd_iqd(numeric,text,uuid,text,uuid,timestamptz,timestamptz,numeric,timestamptz,boolean) to service_role;
