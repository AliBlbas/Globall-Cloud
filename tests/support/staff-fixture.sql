-- Shared local fixture. Every suite rolls back its own transaction.
-- Only include via a test suite from the tests directory on disposable PostgreSQL.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() !~ '^gc_work_test[0-9]*$' or inet_server_addr() is not null
    then raise exception 'Use an empty local gc_work_test database via a Unix socket'; end if;
end $$;

create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema private;
create schema fixture;
grant usage on schema auth, private, fixture to anon, authenticated, service_role;

create function fixture.id(n int) returns uuid language sql immutable as
  $$ select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function fixture.check_ok(ok boolean,label text) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'FAIL: %',label; end if;
  raise notice 'PASS %',label;
end $$;
create function fixture.denied(stmt text,want text,label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate=want or sqlerrm=want then raise notice 'PASS %',label; return; end if;
    raise exception 'FAIL: %, expected %, received % (%)',label,want,sqlerrm,sqlstate;
  end;
  raise exception 'FAIL: %, unexpectedly succeeded',label;
end $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
create function auth.uid() returns uuid language sql stable as
  $$ select (auth.jwt()->>'sub')::uuid $$;
-- Synthetic signed claim shapes and session rows. No application secrets.
create function fixture.login(n int, level text default 'aal2', age_seconds int default -2, extra jsonb default '{}')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (jsonb_build_object(
    'sub',fixture.id(n),'session_id',fixture.id(n+10),'aal',level,
    'role','authenticated','is_anonymous',false,
    'amr',jsonb_build_array(jsonb_build_object('method','totp',
      'timestamp',floor(extract(epoch from clock_timestamp()))::bigint - age_seconds))
  )||extra)::text,true);
end $$;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
  is_anonymous boolean default false, banned_until timestamptz, deleted_at timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid,aal text,factor_id uuid,
  not_after timestamptz,oauth_client_id uuid);
create table auth.mfa_factors(id uuid primary key,user_id uuid,status text,factor_type text);
create table public.staff(id uuid primary key references auth.users(id) on delete cascade,
  full_name text, role text, branch text, email text, is_active boolean not null default true,
  active boolean, updated_at timestamptz not null default now());
create table public.customer_directory(auth_user_id uuid, label text);
alter table auth.sessions add column created_at timestamptz default now(), add column updated_at timestamptz default now(),
  add column refreshed_at timestamptz, add column user_agent text, add column ip inet;
insert into auth.users(id,email,email_confirmed_at)
  select fixture.id(n),'staff'||n||'@example.invalid',now() from generate_series(1,8) n;
insert into public.staff(id,email,role,branch,active,full_name)
 select fixture.id(n),'staff'||n||'@example.invalid',
   (array['super_admin','admin','warehouse_uae','accountant','warehouse_china','driver','operations','warehouse_erbil'])[n],
   (array['all','all','dubai','all','china','hawler','all','hawler'])[n],true,'Fixture '||n
 from generate_series(1,8) n;
insert into auth.sessions(id,user_id,aal,factor_id,user_agent)
 select fixture.id(n+10),fixture.id(n),'aal2',fixture.id(n+20),'Mozilla (iPhone) Safari/605.1'
 from generate_series(1,8) n;
insert into auth.mfa_factors
 select fixture.id(n+20),fixture.id(n),'verified','totp' from generate_series(1,8) n;
