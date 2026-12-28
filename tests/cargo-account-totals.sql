\ir support/staff-fixture.sql
create table public.cargo_customer_balances(customer_key text primary key,billed_usd numeric(14,2),paid_usd numeric(14,2),due_usd numeric(14,2),unpriced_lines integer);
create table public.cargo_payments(customer_key text,directory_customer_id uuid,customer_label text,gc_code text,amount_usd numeric(12,2),load_id uuid,voided_at timestamptz);
grant select on public.cargo_customer_balances,public.cargo_payments to service_role;
\ir ../supabase/migrations/20261228181317_cargo_account_totals.sql
set local role anon;
select fixture.denied('select * from public.gc_cargo_account_totals_v1','42501','guest cannot read money');
set local role authenticated;
select fixture.denied('select * from public.gc_cargo_account_totals_v1','42501','customers cannot read all totals');
set local role service_role;
select fixture.check_ok((select complete and billed_usd=0 and paid_usd=0 and credit_usd=0 and due_usd=0 and debtors=0 and unpriced_lines=0 from public.gc_cargo_account_totals_v1),'real empty balance');
reset role;
insert into public.cargo_customer_balances values
 ('ONE',125.40,10.20,115.20,2),('TWO',0,15.70,-15.70,0),('THREE',5.08,0,5.08,1);
insert into public.cargo_payments values
 (fixture.id(200)::text,fixture.id(200),'Alice','GC-990',1.50,null,null),
 ('ONE',null,'One',null,10.20,null,null),('GONE',null,'Gone',null,999,null,now()),
 ('NOT ADVANCE',null,'Not advance',null,999,fixture.id(100),null);
select fixture.check_ok((select complete and billed_usd=130.48 and paid_usd=27.40 and credit_usd=17.20 and due_usd=120.28 and debtors=2 and unpriced_lines=3 from public.gc_cargo_account_totals_v1),'one receipt once, debts and credits stay separate');
insert into public.cargo_customer_balances values(fixture.id(200)::text,1.75,1.50,.25,0);
insert into public.cargo_payments values ('WALKIN',null,'Walkin',null,.13,null,null);
select fixture.check_ok((select complete and paid_usd=27.53 and due_usd=120.53 and credit_usd=15.83 and debtors=3 from public.gc_cargo_account_totals_v1),'first cargo absorbs advance, walk-in has separate credit');
update public.cargo_payments set gc_code='GC-990' where customer_key='WALKIN';
select fixture.check_ok(not (select complete from public.gc_cargo_account_totals_v1),'a name is not a directory identity');
update public.cargo_payments set directory_customer_id=fixture.id(100),customer_key=fixture.id(209)::text where customer_key='WALKIN';
select fixture.check_ok(not (select complete from public.gc_cargo_account_totals_v1),'mismatched ids produce no usable summary');
update public.cargo_payments set voided_at=now();
update public.cargo_customer_balances set paid_usd=null where customer_key='TWO';
select fixture.check_ok(not (select complete from public.gc_cargo_account_totals_v1),'do not replace a broken source with zero');
rollback;
