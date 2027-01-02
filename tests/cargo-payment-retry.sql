-- Run from tests/ on an empty disposable PostgreSQL 17 cluster. The fixture
-- rejects a network connection or a non-test database and starts a transaction.
\ir support/loads-fixture.sql
alter table public.ledger_cash_entries
  alter id set default gen_random_uuid(), add column fx_rate_to_usd numeric,
  add column kind text, add column note text, add column recorded_by uuid,
  add column source text, add column source_ref text unique;
\ir ../supabase/migrations/20261214013422_cargo_cash_ledger_insert.sql
insert into public.customer_directory(id,gc_code,name) values(fixture.id(71),'GC-340','Test');

set local role service_role;
select id as old_id from public.cargo_record_payment_v1(
  fixture.id(71)::text,fixture.id(71),'GC-340','Test',null,'USD',4,null,'cash',null,current_date,fixture.id(4)
) \gset
reset role;
\ir ../supabase/migrations/20261226120753_cargo_payment_request_retry.sql
select fixture.check_ok((select amount=4 and request_id is null from public.cargo_payments where id=:'old_id'),
 'pre-existing receipt unchanged');

create function fixture.collect(k int, amount numeric default 8, actor int default 4, account_id int default 71,
  fx numeric default null, method text default 'cash', received_on date default current_date, note text default null)
returns jsonb language sql as $$
  select public.cargo_record_payment_v2(fixture.id(k),fixture.id(account_id)::text,fixture.id(account_id),'GC-340','Test',null,
    case when fx is null then 'USD' else 'IQD' end,amount,fx,method,note,received_on,fixture.id(actor))
$$;
set local role anon;
select fixture.denied('select fixture.collect(711)','42501','visitor cannot post a receipt');
set local role authenticated;
select fixture.denied('select fixture.collect(711)','42501','signed in customer cannot bypass the staff service');
set local role service_role;
select fixture.denied('select fixture.collect(null)','cargo_payment_request_required','key required on new RPC');
select fixture.collect(711) as original \gset
select fixture.check_ok(:'original'::jsonb->>'replayed'='false','first receipt posted');
select fixture.check_ok(fixture.collect(711)=(:'original'::jsonb || '{"replayed":true}'::jsonb),'same receipt returned after lost reply');
select fixture.denied('select fixture.collect(711,'||setting||')','cargo_payment_request_changed','conflict on '||label)
from (values ('amount=>9','amount'),('actor=>1','staff member'),('account_id=>72','customer'),
  ('fx=>1500','currency'),('method=>''card''','method'),('received_on=>current_date-1','day'),('note=>''changed''','note')) t(setting,label);
reset role;
select fixture.check_ok((select count(*)=2 from public.cargo_payments)
  and (select count(*)=2 and sum(amount)=12 from public.ledger_cash_entries),
  'one extra receipt and one drawer entry across retries and conflicts');
set local role service_role;
select fixture.check_ok(fixture.collect(712)->>'replayed'='false','equal amount from another form is separate');
select fixture.check_ok(fixture.collect(713,24000,fx=>1500)->>'amount_usd'='16.00','IQD conversion applied once');
select fixture.check_ok(fixture.collect(713,24000,fx=>1500)->>'replayed'='true','IQD replay');
select fixture.denied('select fixture.collect(713,24000,fx=>1400)','cargo_payment_request_changed','different rate rejected');
select public.cargo_void_payment_v1((:'original'::jsonb->>'id')::uuid,fixture.id(4),'Test correction') is not null;
select fixture.denied('select fixture.collect(711)','cargo_payment_already_voided','cannot revive a voided receipt');
reset role;
select fixture.check_ok((select count(*)=4 and count(voided_at)=1 from public.cargo_payments)
  and (select count(*)=5 and count(*) filter(where direction='out')=1 from public.ledger_cash_entries),
  'only the correction has a compensating entry');

reset role;
create table public.exchange_rates(id uuid primary key,base_currency text,quote_currency text,is_active boolean,rate numeric,usd_to_iqd numeric);
insert into public.exchange_rates values(fixture.id(990),'USD','IQD',true,1687.50,1687.50);
grant select on public.exchange_rates to service_role;
\ir ../supabase/migrations/20261229000845_confirm_current_market_payment.sql
create function fixture.collect_market(request integer, quote_id integer, fx numeric, amount numeric default 168750)
returns jsonb language sql as $$
  select public.gc_record_market_payment(fixture.id(quote_id),fixture.id(request),fixture.id(71)::text,fixture.id(71),
    'GC-340','Test',null,'IQD',amount,fx,'cash',null,current_date,fixture.id(4))
$$;
set local role authenticated;
select fixture.denied('select fixture.collect_market(981,990,1687.5)','42501','staff service required for market receipt');
set local role service_role;
select fixture.denied('select fixture.collect_market(981,990,1682.5)','cargo_market_rate_changed','cannot confuse selling and buying');
select fixture.collect_market(981,990,1687.5) as market_first \gset
select fixture.check_ok((:'market_first'::jsonb->>'amount_usd')::numeric=100 and (:'market_first'::jsonb->>'replayed')::boolean=false,'168750 dinars records exactly 100 dollars');
reset role;
update public.exchange_rates set is_active=false;
insert into public.exchange_rates values(fixture.id(991),'USD','IQD',true,1690,1690);
set local role service_role;
select fixture.check_ok(fixture.collect_market(981,990,1687.5)=(:'market_first'::jsonb || '{"replayed":true}'::jsonb),'retry returns the original even after repricing');
select fixture.denied('select fixture.collect_market(982,990,1687.5)','cargo_market_rate_changed','stale market form makes no new receipt');
select fixture.denied('select fixture.collect_market(981,991,1690)','cargo_payment_request_changed','a retry cannot change the original conversion');
select fixture.check_ok((select count(*)=1 and min(fx_iqd_per_usd)=1687.50 from public.cargo_payments where request_id in (fixture.id(981),fixture.id(982))),'only the original market payment was written');
-- The cash book calls a load بار, the word staff and customers use. What is already in the book keeps its text.
reset role;
\ir ../supabase/migrations/20270102031116_cash_book_word_for_load.sql
set local role authenticated;
select fixture.denied('select public.cargo_void_payment_v1(fixture.id(1),fixture.id(4),''x'')','42501','a signed in customer still cannot void a payment');
select fixture.denied('select public.cargo_record_payment_v1(''x'',null,null,''x'',null,''USD'',1,null,''cash'',null,null,null)','42501','or record one');
set local role service_role;
select fixture.collect(714,note=>'door') as named \gset
select public.cargo_void_payment_v1((:'named'::jsonb->>'id')::uuid,fixture.id(4),'wrong day') is not null;
reset role;
select fixture.check_ok((select array_agg(note order by direction)=array['بار · GC-340 · door','هەڵوەشاندنەوەی پارەی بار · GC-340 · wrong day']
    and array_agg(amount order by direction)=array[8,8]::numeric[]
  from public.ledger_cash_entries where source_ref like 'cargo-pay-'||(:'named'::jsonb->>'id')||'%'),
  'a payment for a load and its reversal say بار');
rollback;
