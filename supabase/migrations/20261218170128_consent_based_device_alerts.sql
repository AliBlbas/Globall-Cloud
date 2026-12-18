-- A user must explicitly enroll each browser. The existing, authenticated
-- notification worker only sends an empty Web Push signal. Account details,
-- links, balances, shipment identifiers and message contents stay in the app.
create table public.gc_push_signers (
  id uuid primary key,
  public_key text not null unique check(public_key ~ '^B[A-Za-z0-9_-]{86}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  checked_at timestamptz not null default now()
);
create unique index gc_push_one_key on public.gc_push_signers(active) where active;
create table public.gc_push_devices (
  id uuid primary key,
  customer_id uuid not null references public.customer_directory(id),
  customer_user_id uuid not null,
  signer uuid not null references public.gc_push_signers(id),
  address bytea,
  fingerprint bytea not null,
  locale text not null check(locale in ('ckb','en','ar')),
  granted_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  covered_through timestamptz not null,
  next_attempt timestamptz not null default now(),
  attempts integer not null default 0,
  lease uuid,
  pending_through timestamptz,
  accepted_at timestamptz,
  outcome text check(outcome in ('accepted','expired','invalid','retry','stopped')),
  check((revoked_at is null)=(address is not null)),
  check((lease is null)=(pending_through is null))
);
create unique index gc_push_current_address on public.gc_push_devices(fingerprint) where revoked_at is null;
create index gc_push_enrolment on public.gc_push_devices(customer_id,customer_user_id,granted_at desc);
create index gc_push_customer on public.gc_push_devices(customer_user_id) where revoked_at is null;
create index gc_push_due on public.gc_push_devices(next_attempt,id) where revoked_at is null;
create index gc_push_key on public.gc_push_devices(signer);
alter table public.gc_push_signers enable row level security;
alter table public.gc_push_devices enable row level security;
revoke all on public.gc_push_signers,public.gc_push_devices from public,anon,authenticated,service_role;

-- Only the existing worker can initialize an absent key. The private P-256
-- key and a separate random encryption key are held in the project vault.
-- A missing key after a restore requires fresh opt-in on a new subscription.
create function public.gc_push_provision(p_public text,p_material text)
returns boolean language plpgsql security definer set search_path='' as $$
declare key_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('gc:push:signer',0));
  if exists(select 1 from public.gc_push_signers k join vault.secrets v on v.id=k.id where k.active)
    then return false; end if;
  if p_public is null or p_public!~'^B[A-Za-z0-9_-]{86}$' or p_material is null or length(p_material) not between 120 and 1500 or
    coalesce(p_material::jsonb->>'private','')!~'^[A-Za-z0-9_-]{120,255}$' or
    coalesce(p_material::jsonb->>'wrap','')!~'^[A-Za-z0-9_-]{43}$' then raise exception 'gc_invalid'; end if;
  update public.gc_push_signers set active=false where active;
  update public.gc_push_devices set revoked_at=now(),address=null,lease=null,pending_through=null,outcome='stopped'
    where revoked_at is null;
  key_id:=vault.create_secret(p_material,'gc-web-push-'||gen_random_uuid()::text,'Device alerts, signing and address encryption');
  insert into public.gc_push_signers(id,public_key) values(key_id,p_public);
  return true;
end $$;

create function public.gc_push_contact_changed()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='customer_directory' then
    if new.auth_user_id is distinct from old.auth_user_id or not coalesce(new.is_active,false) then
      update public.gc_push_devices set revoked_at=now(),address=null,lease=null,pending_through=null,outcome='stopped'
        where customer_id=old.id and revoked_at is null;
    end if;
  elsif tg_op='DELETE' or new.in_app_enabled is not true or new.customer_user_id is distinct from old.customer_user_id then
    update public.gc_push_devices set revoked_at=now(),address=null,lease=null,pending_through=null,outcome='stopped'
      where customer_user_id=old.customer_user_id and revoked_at is null;
  end if;
  return null;
end $$;
create trigger gc_push_identity_change after update of auth_user_id,is_active on public.customer_directory
  for each row execute function public.gc_push_contact_changed();
create trigger gc_push_opt_out after update of in_app_enabled,customer_user_id or delete on public.customer_notification_preferences
  for each row execute function public.gc_push_contact_changed();

create function public.gc_push_preferences(p_actor uuid,p_customer uuid,p_action text,p_key uuid,p_address text,p_language text,p_signer text)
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
  if p_address is not null then
    if length(p_address) not between 45 and 1800 or p_address!~'^https://(fcm\.googleapis\.com/(fcm/send|wp)/[A-Za-z0-9:_=-]+|updates\.push\.services\.mozilla\.com/wpush/v[12]/[A-Za-z0-9_=-]+|web\.push\.apple\.com/[A-Za-z0-9_=-]+|[a-z0-9-]{1,63}\.notify\.windows\.com/w/\?token=[A-Za-z0-9%_+=./-]+)$'
      then raise exception 'gc_invalid'; end if;
    fp:=sha256(convert_to(p_address,'UTF8'));
  end if;
  if p_action='enable' then
    if fp is null or not ready or enabled is not true or p_signer is distinct from sign.public_key or p_language is null
      or p_language not in ('ckb','ar','en') then raise exception 'gc_invalid'; end if;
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
  return jsonb_build_object('ready',ready,'channel',coalesce(enabled,false),'publicKey',case when ready then sign.public_key end,'devices',list);
end $$;

-- Coalesce all new unread events for this account into one wakeup per
-- device. Use an expiring lease so concurrent worker calls cannot both send.
create view public.gc_push_ready with (security_invoker=true) as
select d.id,d.signer,d.customer_user_id,d.covered_through,d.next_attempt,d.granted_at,d.lease,d.pending_through,
  public.gc_wa_wake(now(),p.quiet_hours_start,p.quiet_hours_end) as wake_at
from public.gc_push_devices d join public.gc_push_signers k on k.id=d.signer and k.active
join public.customer_directory c on c.id=d.customer_id and c.auth_user_id=d.customer_user_id and c.is_active
join public.customer_notification_preferences p on p.customer_user_id=c.auth_user_id and p.in_app_enabled
where d.revoked_at is null and d.expires_at>now()
  and not exists(select 1 from public.staff f where f.id=d.customer_user_id)
  and not exists(select 1 from public.customer_directory other where other.auth_user_id=d.customer_user_id and other.id<>d.customer_id);
revoke all on public.gc_push_ready from public,anon,authenticated,service_role;

create function public.gc_push_latest(p_user uuid,p_since timestamptz,p_until timestamptz)
returns timestamptz language sql stable security definer set search_path='' as $$
  select n.created_at from public.customer_notifications n where n.customer_user_id=p_user and n.read_at is null
    and n.created_at>greatest(p_since,now()-interval '2 days') and n.created_at<=p_until
    and n.kind in ('cargo_dubai_received','cargo_erbil_arrived','cargo_delivered','delivery_completed','shipment_status','shipment_update','shipment_contents')
  order by n.created_at desc limit 1
$$;

create function public.gc_push_reserve()
returns jsonb language plpgsql security definer set search_path='' as $$
declare signer_id uuid; work jsonb;
begin
  select k.id into signer_id from public.gc_push_signers k join vault.secrets v on v.id=k.id where k.active;
  if not found then return jsonb_build_object('provision',true); end if;
  update public.gc_push_signers set checked_at=now() where id=signer_id;
  update public.gc_push_devices set revoked_at=now(),address=null,lease=null,pending_through=null,outcome='expired'
    where expires_at<=now() and revoked_at is null;
  with candidates as materialized (
    select d.id,n.latest from public.gc_push_devices d join public.gc_push_ready r on r.id=d.id
    cross join lateral (select public.gc_push_latest(r.customer_user_id,r.covered_through,now()) as latest) n
    where d.next_attempt<=now() and r.wake_at<=now() and n.latest is not null
    order by d.next_attempt,d.id limit 12 for update of d skip locked
  ), changes as (
    update public.gc_push_devices d set lease=gen_random_uuid(),pending_through=c.latest,next_attempt=now()+interval '3 minutes'
      from candidates c where d.id=c.id returning d.id,d.lease
  ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'lease',lease)),'[]') into work from changes;
  return jsonb_build_object('rows',work);
end $$;

-- Recheck consent, account links, quiet hours and unread status immediately
-- before dispatch. Never place an address or a signing key in a job log.
create function public.gc_push_open(p_id uuid,p_lease uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.gc_push_ready; material jsonb; endpoint text; pub text;
begin
  select * into r from public.gc_push_ready where id=p_id and lease=p_lease and next_attempt>now() and wake_at<=now();
  if not found or public.gc_push_latest(r.customer_user_id,r.covered_through,r.pending_through) is null then return null; end if;
  select v.decrypted_secret::jsonb,k.public_key into material,pub from vault.decrypted_secrets v
    join public.gc_push_signers k on k.id=v.id where k.id=r.signer and k.active;
  if not found then return null; end if;
  select extensions.pgp_sym_decrypt(address,material->>'wrap') into endpoint from public.gc_push_devices
    where id=p_id and lease=p_lease and revoked_at is null;
  if endpoint is null then return null; end if;
  return jsonb_build_object('endpoint',endpoint,'private',material->>'private','publicKey',pub);
end $$;

create function public.gc_push_finish(p_id uuid,p_lease uuid,p_state text)
returns boolean language plpgsql security definer set search_path='' as $$
declare stop boolean; ok boolean;
begin
  if p_state is null or p_state not in ('accepted','expired','invalid','retry') then raise exception 'gc_invalid'; end if;
  stop:=p_state in ('expired','invalid'); ok:=p_state='accepted';
  update public.gc_push_devices d set
    covered_through=case when ok then pending_through else covered_through end,
    accepted_at=case when ok then now() else accepted_at end,
    attempts=case when ok then 0 else least(attempts+1,12) end,
    next_attempt=case when ok then now()+interval '60 seconds' else now()+interval '2 minutes'*power(2,least(attempts,6)) end,
    revoked_at=case when stop then now() end,address=case when stop then null else address end,
    outcome=p_state,lease=null,pending_through=null
  where id=p_id and lease=p_lease and revoked_at is null;
  return found;
end $$;

revoke all on function public.gc_push_provision(text,text),public.gc_push_contact_changed(),
  public.gc_push_preferences(uuid,uuid,text,uuid,text,text,text),public.gc_push_latest(uuid,timestamptz,timestamptz),
  public.gc_push_reserve(),public.gc_push_open(uuid,uuid),public.gc_push_finish(uuid,uuid,text)
from public,anon,authenticated,service_role;
grant execute on function public.gc_push_provision(text,text),public.gc_push_preferences(uuid,uuid,text,uuid,text,text,text),
  public.gc_push_reserve(),public.gc_push_open(uuid,uuid),public.gc_push_finish(uuid,uuid,text) to service_role;
