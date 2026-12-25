-- Which notices wake a customer's phone, and what it takes to switch the alerts on.
\ir support/staff-fixture.sql

-- The tables and helpers the alerts stand on, as they are in production.
create schema extensions; create extension pgcrypto schema extensions;
create schema vault;
create table vault.secrets(id uuid primary key default gen_random_uuid(), secret text, name text, description text);
create view vault.decrypted_secrets as select id,name,secret as decrypted_secret from vault.secrets;
create function vault.create_secret(p_secret text,p_name text,p_description text) returns uuid language sql as
  $$ insert into vault.secrets(secret,name,description) values(p_secret,p_name,p_description) returning id $$;
drop table public.customer_directory;
create table public.customer_directory(id uuid primary key, auth_user_id uuid, is_active boolean not null default true);
create table public.customer_notification_preferences(customer_user_id uuid primary key references auth.users(id) on delete cascade,
  email_enabled boolean not null default false, whatsapp_enabled boolean not null default false, sms_enabled boolean not null default false,
  in_app_enabled boolean not null default true, quiet_hours_start time, quiet_hours_end time, updated_at timestamptz not null default now());
create table public.customer_notifications(id uuid primary key default gen_random_uuid(), customer_user_id uuid not null, kind text not null,
  event_key text, title text, body text, read_at timestamptz, created_at timestamptz not null default now());
create function public.gc_require_portal(p_actor uuid,p_customer uuid) returns void language plpgsql stable set search_path='' as $$
begin
  if not exists(select 1 from public.customer_directory d where d.id=p_customer and d.auth_user_id=p_actor and d.is_active)
    or exists(select 1 from public.customer_directory d where d.auth_user_id=p_actor and d.id<>p_customer)
    or exists(select 1 from public.staff where id=p_actor) then raise exception 'gc_forbidden'; end if;
end $$;
create function public.gc_wa_wake(p_now timestamptz,p_start time,p_end time) returns timestamptz language sql stable set search_path='' as
  $$ select case when p_start is null and p_end is null then p_now else p_now+interval '1 day' end $$;
\ir ../supabase/migrations/20261218170128_consent_based_device_alerts.sql
\ir ../supabase/migrations/20261225123000_phone_alerts_in_one_tap.sql

-- Customers 101 (never opened the settings), 102 (switched notices off), 103 (quiet hours and channels of their own), 104 (closed account).
insert into auth.users(id,email) select fixture.id(n),'customer'||n||'@example.invalid' from generate_series(101,104) n;
insert into public.customer_directory(id,auth_user_id,is_active) select fixture.id(n+100),fixture.id(n),n<>104 from generate_series(101,104) n;
insert into public.customer_notification_preferences(customer_user_id,in_app_enabled) values(fixture.id(102),false);
insert into public.customer_notification_preferences(customer_user_id,email_enabled,quiet_hours_start,quiet_hours_end) values(fixture.id(103),true,'22:00','08:00');

create function fixture.signer() returns text language sql immutable as $$ select 'B'||repeat('A',86) $$;
create function fixture.address(n int) returns text language sql immutable as $$ select 'https://web.push.apple.com/'||repeat('a',60)||n $$;
create function fixture.alerts(n int,action text,key int default null,address int default null) returns jsonb language sql as
  $$ select public.gc_push_preferences(fixture.id(n),fixture.id(n+100),action,fixture.id(key),
    case when address is not null then fixture.address(address) end,'ckb',fixture.signer()) $$;
grant execute on all functions in schema fixture to service_role;

set local role service_role;
select fixture.check_ok(public.gc_push_provision(fixture.signer(),jsonb_build_object('private',repeat('p',150),'wrap',repeat('w',43))::text),'the worker sets the alerts up');

-- Switching on ---------------------------------------------------------------------------------------------------------
select fixture.check_ok(fixture.alerts(101,'get')->>'channel'='true','a customer who never saved a setting may switch the alerts on');
reset role;
select fixture.check_ok(not exists(select 1 from public.customer_notification_preferences where customer_user_id=fixture.id(101)),'looking at the page saves nothing');
set local role service_role;
select fixture.check_ok(jsonb_array_length(fixture.alerts(101,'enable',501,1)->'devices')=1,'one tap switches the phone on');
reset role;
select fixture.check_ok((select in_app_enabled and not email_enabled and not whatsapp_enabled and not sms_enabled and quiet_hours_start is null
  from public.customer_notification_preferences where customer_user_id=fixture.id(101)),'the tap saves the setting the alerts need and no other channel');
select fixture.check_ok(exists(select 1 from public.gc_push_ready where id=fixture.id(501)),'the worker can reach that phone');

set local role service_role;
select fixture.check_ok(fixture.alerts(102,'get')->>'channel'='false','notices that were switched off are reported as off');
select fixture.check_ok(jsonb_array_length(fixture.alerts(102,'enable',502,2)->'devices')=1,'asking for alerts switches the notices on again');
select fixture.check_ok(jsonb_array_length(fixture.alerts(103,'enable',503,3)->'devices')=1,'a customer with settings of their own switches the phone on');
reset role;
select fixture.check_ok((select in_app_enabled from public.customer_notification_preferences where customer_user_id=fixture.id(102)),'and that is saved');
select fixture.check_ok((select in_app_enabled and email_enabled and quiet_hours_start='22:00' and quiet_hours_end='08:00'
  from public.customer_notification_preferences where customer_user_id=fixture.id(103)),'quiet hours and other channels stay as they were');

set local role service_role;
select fixture.denied($$ select fixture.alerts(104,'enable',504,4) $$,'gc_forbidden','a closed account cannot switch alerts on');
select fixture.denied($$ select public.gc_push_preferences(fixture.id(101),fixture.id(202),'enable',fixture.id(505),fixture.address(5),'ckb',fixture.signer()) $$,'gc_forbidden','nobody switches alerts on for another customer');
select fixture.denied($$ select fixture.alerts(103,'enable',506,1) $$,'gc_conflict','a phone that belongs to another account is refused');
reset role;
select fixture.check_ok((select count(*)=3 from public.customer_notification_preferences),'a refused request saves no setting');
set local role service_role;
select fixture.check_ok(jsonb_array_length(fixture.alerts(101,'disable',501)->'devices')=0,'one tap switches the phone off');
reset role;
select fixture.check_ok((select in_app_enabled from public.customer_notification_preferences where customer_user_id=fixture.id(101)),'the notices in the portal stay on');
update public.customer_notification_preferences set in_app_enabled=false where customer_user_id=fixture.id(102);
select fixture.check_ok(not exists(select 1 from public.gc_push_devices where customer_user_id=fixture.id(102) and revoked_at is null),'switching the notices off still stops the phone');

-- Which notices wake the phone -----------------------------------------------------------------------------------------
create function fixture.wakes(k text) returns boolean language plpgsql as $$ declare found boolean; begin
  delete from public.customer_notifications;
  insert into public.customer_notifications(customer_user_id,kind) values(fixture.id(103),k);
  return public.gc_push_latest(fixture.id(103),now()-interval '1 minute',now()) is not null; end $$;
select fixture.check_ok(fixture.wakes(k),'a phone hears '||k) from unnest(array['warehouse_received','cargo_dubai_received','cargo_shipped','cargo_erbil_cartons',
  'cargo_erbil_arrived','cargo_delivered','delivery_completed','shipment_status','shipment_update','shipment_contents']) k;
select fixture.check_ok(not fixture.wakes(k),'a phone stays quiet for '||k) from unnest(array['cargo_payment','quote_rejected','announcement']) k;
insert into public.customer_notifications(customer_user_id,kind,read_at) values(fixture.id(103),'cargo_shipped',now());
select fixture.check_ok(public.gc_push_latest(fixture.id(103),now()-interval '1 minute',now()) is null,'news that was already read wakes nobody');
delete from public.customer_notifications;
insert into public.customer_notifications(customer_user_id,kind,created_at) values(fixture.id(103),'cargo_shipped',now()-interval '3 days');
select fixture.check_ok(public.gc_push_latest(fixture.id(103),now()-interval '9 days',now()) is null,'news older than two days wakes nobody');

-- Who may ask ----------------------------------------------------------------------------------------------------------
select fixture.check_ok(not has_function_privilege(r,f,'execute'),r||' cannot call '||f) from unnest(array['anon','authenticated']) r,
  unnest(array['public.gc_push_preferences(uuid,uuid,text,uuid,text,text,text)','public.gc_push_latest(uuid,timestamptz,timestamptz)']) f;
select fixture.check_ok(has_function_privilege('service_role','public.gc_push_preferences(uuid,uuid,text,uuid,text,text,text)','execute')
  and not has_function_privilege('service_role','public.gc_push_latest(uuid,timestamptz,timestamptz)','execute'),'only the server switches alerts, and it reads no notices through them');
select fixture.check_ok((select bool_and(prosecdef and proconfig=array['search_path=""']) from pg_proc
  where oid in ('public.gc_push_preferences(uuid,uuid,text,uuid,text,text,text)'::regprocedure,'public.gc_push_latest(uuid,timestamptz,timestamptz)'::regprocedure)),'both keep their fixed search path');
rollback;
