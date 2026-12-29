-- Seed for .github/workflows/backup-selftest.yml: a small "production" with
-- the same kinds of objects the real one has, so the self-test backs up and
-- restores each of them. Runs as postgres on a throwaway local Supabase.
\set ON_ERROR_STOP on

-- Reproduce the hosted pg_tle layout with a harmless local fixture. No
-- external installer or production SQL is involved in this drill.
create extension if not exists pg_tle;
select pgtle.install_extension('supabase-dbdev','0.0.5','PostgreSQL package manager',
$fixture$
  create schema dbdev;
  create function dbdev.gc_selftest() returns text language sql immutable
    as $$ select 'local-test'::text $$;
$fixture$);
create extension "supabase-dbdev" with schema "extensions" version '0.0.5';

create schema if not exists private;

create table public.customer_directory (
  id uuid primary key default gen_random_uuid(),
  serial_no bigserial unique,
  auth_user_id uuid, gc_code text, code text,
  user_id uuid unique,
  created_at timestamptz not null default now()
);

-- A trigger on auth.users that calls an app function (like the real
-- on_auth_user_created_link_customer): supabase db dump leaves it out,
-- extras.sql must bring it back.
create function private.link_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.customer_directory (user_id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created_link after insert on auth.users
  for each row execute function private.link_auth_user();

create table public.shipments (
  id bigint primary key,
  code text not null unique,
  payload jsonb,
  created_at timestamptz not null default now()
);
insert into public.shipments
  select g, 'GC-' || g, jsonb_build_object('n', g, 'note', 'کوردی ' || g) from generate_series(1, 250) g;
alter table public.shipments enable row level security;
create policy "staff read shipments" on public.shipments for select to authenticated using (true);

-- Odd names and values a dump must survive.
create table public."Globall Cloud" (id int primary key, "note, with comma" text);
insert into public."Globall Cloud" values (1, E'tab\there, newline\nthere, back\\slash, كوردی');

-- A Storage policy (also left out by supabase db dump).
create policy "selftest owners read photos" on storage.objects for select to authenticated
  using (bucket_id = 'selftest-photos' and owner = auth.uid());

-- A scheduled job: the restored copy must keep it but switched off.
create extension if not exists pg_cron;
select cron.schedule('selftest-nightly', '0 3 * * *', 'select 1');

-- Exercise the actual access schema on a disposable Supabase. The row type
-- is required by the migration. No staff or owner is created in this drill.
create table public.staff (
  id uuid primary key, full_name text, role text, branch text, email text,
  is_active boolean, active boolean, updated_at timestamptz
);
alter table public.staff enable row level security;
grant usage on schema private to authenticated;
\ir ../../supabase/migrations/20261219010339_owner_access_review.sql

-- Include an empty work history. A Supabase template grants EXECUTE on
-- new public functions to multiple API roles. An ordinary pg_dump may not
-- remove the extra grants for either of the two public review wrappers.
\ir work-relations.sql
\ir ../../supabase/migrations/20261219085958_my_staff_sessions.sql
\ir ../../supabase/migrations/20261220215353_operational_review_queue.sql
