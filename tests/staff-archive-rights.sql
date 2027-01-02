-- The server adds records to the shipment archive (staff-shipment-v5) and corrects finance invoices (super-admin-control).
-- Synthetic rows in a disposable local database; everything is rolled back.
\ir support/finance-fixture.sql
-- The rights as the live database had them.
revoke all on public.shipments,public.shipment_invoices from service_role;
grant select,update on public.shipments to service_role;
grant select on public.shipment_invoices to service_role;
insert into public.shipments(id,customer_gc_code,status) values(fixture.id(91),'GC-340','delivered'),(fixture.id(92),'GC-340','delivered');
insert into public.shipment_invoices(id,shipment_id,total,paid_total,status) values(fixture.id(81),fixture.id(91)::text,100,0,'issued');

\ir ../supabase/migrations/20270102031102_staff_archive_and_invoice_rights.sql

set local role service_role;
insert into public.shipments(id,customer_gc_code,status) values(fixture.id(93),'GC-370','received_origin'),(fixture.id(94),'GC-370','received_origin');
-- The server takes a record back when its goods could not be saved.
delete from public.shipments where id=fixture.id(94);
select fixture.check_ok((select array_agg(id order by id)=array[fixture.id(91),fixture.id(92),fixture.id(93)] from public.shipments),
  'a record is added to the archive, and a half-saved one is taken back');
update public.shipment_invoices set shipment_id=fixture.id(92)::text where id=fixture.id(81);
select fixture.check_ok((select shipment_id=fixture.id(92)::text from public.shipment_invoices where id=fixture.id(81)),'an invoice moves to the right shipment');
update public.shipment_invoices set status='void' where id=fixture.id(81) and paid_total=0;
select fixture.check_ok((select status='void' from public.shipment_invoices where id=fixture.id(81)),'an unpaid invoice is cancelled');
delete from public.shipment_invoices where id=fixture.id(81) and paid_total=0;
select fixture.check_ok(not exists(select 1 from public.shipment_invoices),'an unpaid invoice is deleted');
select fixture.denied('insert into public.shipment_invoices(id) values(fixture.id(82))','42501','a new invoice still comes only from its own routine');
set local role authenticated;
select fixture.denied('insert into public.shipments(id) values(fixture.id(95))','42501','a browser adds nothing past the server');
select fixture.denied('delete from public.shipments','42501','a browser deletes no record');
select fixture.denied('update public.shipment_invoices set total=0','42501','a browser changes no invoice');
set local role anon;
select fixture.denied('select * from public.shipments','42501','no archive without an account');
select fixture.denied('delete from public.shipment_invoices','42501','no invoice without an account');
rollback;
