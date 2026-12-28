\ir support/staff-fixture.sql
create table public.quote_requests(id uuid primary key,customer_user_id uuid);
insert into public.quote_requests values (fixture.id(1),fixture.id(71));
\ir ../supabase/migrations/20261228183205_quote_retry_identity.sql
insert into public.quote_requests values
 (fixture.id(2),fixture.id(71),null,null),
 (fixture.id(3),fixture.id(71),fixture.id(60),repeat('a',64)),
 (fixture.id(4),fixture.id(72),fixture.id(60),repeat('b',64));
select fixture.denied('insert into public.quote_requests values(fixture.id(5),fixture.id(71),fixture.id(60),repeat(''a'',64))','23505','same submission cannot create another row');
select fixture.denied('insert into public.quote_requests values(fixture.id(6),fixture.id(71),fixture.id(60),repeat(''b'',64))','23505','changed submission cannot reuse the same key');
select fixture.denied('insert into public.quote_requests values(fixture.id(7),fixture.id(71),fixture.id(80),null)','23514','missing receipt key');
select fixture.check_ok((select count(*)=4 from public.quote_requests),'legacy rows preserved and different customers stay separate');
update public.quote_requests set customer_user_id=null where id=fixture.id(3);
select fixture.check_ok((select customer_user_id is null and submission_id=fixture.id(60) from public.quote_requests where id=fixture.id(3)),'account removal can still detach historical rows');
rollback;
