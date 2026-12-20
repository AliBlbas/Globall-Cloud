-- This fixture only runs on a disposable, socket-only PostgreSQL database.
\ir support/staff-fixture.sql
create table public.warehouse_receipts (
  id uuid default gen_random_uuid() primary key,
  barcode text, location text default 'Dubai', gc_code text default 'GC-123',
  idempotency_key text not null unique default gen_random_uuid()::text,
  label_metadata jsonb not null default '{"source":"warehouse_receiving"}'
);
insert into public.warehouse_receipts (barcode) values ('JTE300500000001'),(null);
insert into public.warehouse_receipts (barcode, label_metadata) values
  ('OLD-A','{}'),('OLD-A','{}'),('JTE300500000001','{"source":"manual"}');
\ir ../supabase/migrations/20261220210214_warehouse_tracking_unique.sql
select fixture.check_ok((select count(*)=5 from public.warehouse_receipts), 'all old receipts retained');
select fixture.check_ok((select indisvalid and indisunique from pg_index
  where indexrelid='public.warehouse_receipts_waybill_uidx'::regclass), 'unique guard is valid');
select fixture.denied($q$insert into public.warehouse_receipts(barcode,location,gc_code)
  values('JTE300500000001','China','GC-124')$q$, '23505', 'two devices with different receipt IDs cannot receive the same waybill');
select fixture.denied($q$insert into public.warehouse_receipts(barcode)
  values('  jte 3005 00000001 ')$q$, '23505', 'case and spaces are immaterial');
select fixture.denied($q$insert into public.warehouse_receipts(barcode)
  values('ＪＴＥ３００５０００００００１')$q$, '23505', 'full width printed input normalizes identically');
insert into public.warehouse_receipts(barcode) values
  ('JTE300500000002'),('00000000012345'),('000000000123456'),
  ('AA/BB-1200'),('AA.BB-1200'),('AA_BB-1200'),(null), (null),(''),(''),('  '),('  ');
select fixture.check_ok((select count(*)=17 from public.warehouse_receipts),
  'distinct codes, leading zeros, punctuation and untracked receipts are preserved');
select fixture.denied($q$insert into public.warehouse_receipts(barcode) values('00000000012345')$q$,
  '23505', 'identical numeric labels protected');
select fixture.denied($q$update public.warehouse_receipts set barcode='aa/bb-1200' where barcode='JTE300500000002'$q$,
  '23505', 'a correction cannot overwrite a different receipt');
select fixture.check_ok((select count(*)=1 from public.warehouse_receipts where barcode='JTE300500000002'),
  'failed correction leaves the prior barcode unchanged');
select fixture.check_ok(not has_table_privilege('authenticated','public.warehouse_receipts','insert')
  and not has_table_privilege('anon','public.warehouse_receipts','select'), 'does not grant new access');
rollback;
