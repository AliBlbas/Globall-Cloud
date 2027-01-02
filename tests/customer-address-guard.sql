-- The server saves a customer's address; nobody else changes it past the server.
-- Synthetic rows in a disposable local database; everything is rolled back.
\ir support/finance-fixture.sql
alter table public.customer_directory add column if not exists code text, add column if not exists gc_code text,
  add column if not exists email text, add column if not exists name text, add column if not exists phone text;
-- The guard as the live database had it.
create or replace function public.protect_customer_identity_fields() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if current_user <> 'service_role' and (new.code is distinct from old.code or new.gc_code is distinct from old.gc_code or new.email is distinct from old.email) then
    raise exception 'Customer identity fields are managed by Super Admin only';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protect_customer_identity_fields on public.customer_directory;
create trigger trg_protect_customer_identity_fields before update on public.customer_directory for each row execute function public.protect_customer_identity_fields();
grant select,update on public.customer_directory to service_role,authenticated;
alter table public.customer_directory disable row level security;
insert into public.customer_directory(id,code,gc_code,name) values(fixture.id(97),'GC-71','GC-71','Shilan');

set local role service_role;
select fixture.denied($q$update public.customer_directory set email='shilan@example.com' where id=fixture.id(97)$q$,'P0001','before: the server itself was refused');
reset role;
\ir ../supabase/migrations/20270102180701_customer_address_guard.sql

set local role service_role;
update public.customer_directory set email='shilan@example.com',name='Shilan Omar',phone='+9647501112222' where id=fixture.id(97);
select fixture.check_ok((select email='shilan@example.com' and name='Shilan Omar' from public.customer_directory where id=fixture.id(97)),'the server saves an address');
set local role authenticated;
select fixture.denied($q$update public.customer_directory set email='other@example.com' where id=fixture.id(97)$q$,'P0001','a browser changes no address');
select fixture.denied($q$update public.customer_directory set gc_code='GC-72' where id=fixture.id(97)$q$,'P0001','a browser changes no GC code');
reset role;
select fixture.denied($q$update public.customer_directory set email=null where id=fixture.id(97)$q$,'P0001','the owner role is refused as before');
rollback;
