-- Nobody could switch phone alerts on: a customer who had never saved a notification setting counted as switched off
-- here, while every other part of the system counts them as on. A missing setting is on, and asking for alerts saves it.
create or replace function public.gc_push_preferences(p_actor uuid,p_customer uuid,p_action text,p_key uuid,p_address text,p_language text,p_signer text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  sign public.gc_push_signers; fp bytea; list jsonb; enabled boolean; prior public.gc_push_devices;
  stamp timestamptz:=clock_timestamp(); ready boolean; secret text;
begin
  perform public.gc_require_portal(p_actor,p_customer);
  if p_action is null or p_action not in ('get','enable','disable') then raise exception 'gc_invalid'; end if;
  if p_action<>'get' then
    if p_key is null then raise exception 'gc_invalid'; end if;
    perform pg_advisory_xact_lock(hashtextextended('gc:push:customer:'||p_customer::text,0));
    perform 1 from public.customer_directory where id=p_customer and auth_user_id=p_actor and is_active for share;
    if not found then raise exception 'gc_forbidden'; end if;
  end if;
  select * into sign from public.gc_push_signers where active;
  ready:=coalesce(sign.checked_at>=now()-interval '12 minutes',false);
  select in_app_enabled into enabled from public.customer_notification_preferences where customer_user_id=p_actor for share;
  enabled:=coalesce(enabled,true);
  if p_address is not null then
    if length(p_address) not between 45 and 1800 or p_address!~'^https://(fcm\.googleapis\.com/(fcm/send|wp)/[A-Za-z0-9:_=-]+|updates\.push\.services\.mozilla\.com/wpush/v[12]/[A-Za-z0-9_=-]+|web\.push\.apple\.com/[A-Za-z0-9_=-]+|[a-z0-9-]{1,63}\.notify\.windows\.com/w/\?token=[A-Za-z0-9%_+=./-]+)$'
      then raise exception 'gc_invalid'; end if;
    fp:=sha256(convert_to(p_address,'UTF8'));
  end if;
  if p_action='enable' then
    if fp is null or not ready or p_signer is distinct from sign.public_key or p_language is null
      or p_language not in ('ckb','ar','en') then raise exception 'gc_invalid'; end if;
    insert into public.customer_notification_preferences as own(customer_user_id,in_app_enabled) values(p_actor,true)
      on conflict(customer_user_id) do update set in_app_enabled=true where not own.in_app_enabled;
    enabled:=true;
    perform pg_advisory_xact_lock(hashtextextended(encode(fp,'hex'),0));
    select * into prior from public.gc_push_devices where id=p_key;
    if found then
      if prior.customer_id<>p_customer or prior.customer_user_id<>p_actor or prior.fingerprint<>fp or prior.locale<>p_language
        or prior.revoked_at is not null or prior.expires_at<=stamp then raise exception 'gc_conflict'; end if;
    else
      update public.gc_push_devices set revoked_at=stamp,address=null,outcome='stopped',lease=null,pending_through=null
        where revoked_at is null and expires_at<=stamp and (customer_id=p_customer or fingerprint=fp);
      if exists(select 1 from public.gc_push_devices where fingerprint=fp and revoked_at is null)
        then raise exception 'gc_conflict'; end if;
      if (select count(*) from public.gc_push_devices where customer_id=p_customer and revoked_at is null)>=5
        or (select count(*) from public.gc_push_devices where customer_id=p_customer and granted_at>stamp-interval '1 day')>=12
        then raise exception 'gc_rate_limit'; end if;
      select decrypted_secret::jsonb->>'wrap' into secret from vault.decrypted_secrets where id=sign.id;
      if secret is null then raise exception 'gc_conflict'; end if;
      insert into public.gc_push_devices(id,customer_id,customer_user_id,signer,address,fingerprint,locale,granted_at,expires_at,covered_through)
        values(p_key,p_customer,p_actor,sign.id,extensions.pgp_sym_encrypt(p_address,secret,'cipher-algo=aes256'),fp,p_language,
          stamp,stamp+interval '90 days',stamp);
    end if;
  elsif p_action='disable' then
    perform 1 from public.gc_push_devices where id=p_key and customer_user_id=p_actor and customer_id=p_customer for update;
    if not found then raise exception 'gc_forbidden'; end if;
    update public.gc_push_devices set revoked_at=stamp,address=null,lease=null,pending_through=null,outcome='stopped'
      where id=p_key and revoked_at is null;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'local',coalesce(d.fingerprint=fp,false),'language',d.locale,
    'since',d.granted_at,'expires',d.expires_at) order by d.granted_at desc),'[]') into list
    from public.gc_push_devices d where d.customer_id=p_customer and d.customer_user_id=p_actor
    and d.revoked_at is null and d.expires_at>stamp and d.signer=sign.id;
  return jsonb_build_object('ready',ready,'channel',enabled,'publicKey',case when ready then sign.public_key end,'devices',list);
end $$;

-- Two notices never reached a phone: the load has left, and every carton is in Erbil.
create or replace function public.gc_push_latest(p_user uuid,p_since timestamptz,p_until timestamptz)
returns timestamptz language sql stable security definer set search_path='' as $$
  select n.created_at from public.customer_notifications n where n.customer_user_id=p_user and n.read_at is null
    and n.created_at>greatest(p_since,now()-interval '2 days') and n.created_at<=p_until
    and n.kind in ('warehouse_received','cargo_dubai_received','cargo_shipped','cargo_erbil_cartons','cargo_erbil_arrived','cargo_delivered','delivery_completed','shipment_status','shipment_update','shipment_contents')
  order by n.created_at desc limit 1
$$;
