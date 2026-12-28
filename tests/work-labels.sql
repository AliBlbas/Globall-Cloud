-- Run only on a disposable local PostgreSQL instance. Includes the live queue's
-- session checks and branch rules. Nothing survives the final rollback.
\ir support/work-fixture.sql
create table public.gc_warehouse_flags(kind text,load_id uuid,code text,origin text,item_id uuid,
  gc_code text,tracking text,expected bigint,actual bigint,days integer);
insert into public.gc_warehouse_flags values
 ('missing',fixture.id(100),'DU-T1','dubai',fixture.id(202),'GC-244',null,8,6,null),
 ('missing',fixture.id(100),'DU-T1','dubai',fixture.id(200),null,null,4,1,null),
 ('extra',fixture.id(101),'CN-T1','china',fixture.id(203),'GC-244',null,1,2,null);
create table public.cargo_packed_cartons(id uuid primary key,code text unique,load_id uuid,reopened_at timestamptz);
alter table public.cargo_parcels add column packed_carton_id uuid references public.cargo_packed_cartons;
create unique index fixture_tracking on public.cargo_parcels(tracking_number);
create index fixture_packed on public.cargo_parcels(packed_carton_id,item_id) where packed_carton_id is not null;
insert into public.cargo_packed_cartons values
 (fixture.id(707),'GC-244-AABBCCDD0022-C001',fixture.id(100),null),
 (fixture.id(708),'GC-244-AABBCCDD0033-C001',fixture.id(100),now());
update public.cargo_parcels set packed_carton_id=fixture.id(707) where id in (fixture.id(301),fixture.id(302),fixture.id(305));
update public.cargo_parcels set packed_carton_id=fixture.id(708) where id=fixture.id(303);
\ir ../supabase/migrations/20261221012822_carton_discrepancies.sql
\ir ../supabase/migrations/20261222092114_work_label_lookup.sql
\ir ../supabase/migrations/20261222113953_work_by_cargo_line.sql
alter table public.cargo_load_items add column created_at timestamptz default current_timestamp - interval '49 hours';
alter table public.ledger_cash_entries add column created_at timestamptz default current_timestamp - interval '30 minutes';
\ir ../supabase/migrations/20261228185725_work_source_times.sql
create function fixture.lookup(tracking text,params jsonb default '{}') returns jsonb language sql volatile as $$
  select public.gc_work_queue(jsonb_build_object('action','list','tracking',tracking)||params)
$$;

select fixture.check_ok(not has_function_privilege('anon','public.gc_work_queue(jsonb)','EXECUTE')
  and not has_function_privilege('service_role','private.gc_work_queue(jsonb)','EXECUTE')
  and not has_function_privilege('authenticated','private.gc_work_rows(public.staff,uuid,uuid,text)','EXECUTE'),
  'unchanged callable surface');
set local role authenticated;
select fixture.denied($q$select fixture.lookup('STK-TEST-1')$q$,'42501','no staff login');
select fixture.login(6);
select fixture.denied($q$select fixture.lookup('STK-TEST-1')$q$,'42501','drivers cannot use the register');
select fixture.login(1);
select fixture.check_ok((fixture.work('detail','recipient',200)#>>'{row,facts,source_at}')::timestamptz
  = current_timestamp - interval '49 hours' and not (fixture.work('detail','recipient',200)#>'{row,facts}')?'last_action_at',
  'a new task reports the age of its own source, without a staff action time');
select fixture.check_ok(public.gc_work_queue('{}')#>>'{counts,recipient_labels}'='11'
  and public.gc_work_queue('{}')#>>'{counts,missing_scans}'='5'
  and public.gc_work_queue('{}')#>>'{counts,surplus_labels}'='1','count labels and actual differences, not issue rows');
select fixture.check_ok(public.gc_work_queue('{"filter":"shortage"}')->>'total'='2'
  and public.gc_work_queue('{"filter":"overage"}')->>'total'='1','separate carton filters');
-- Group checks before the page boundary. Keep the three source quantities
-- independent even when the same line has a task in two branches.
select fixture.check_ok((select x->>'by_line'='true' and x->>'total'='4' and jsonb_array_length(x->'rows')=6
  and x#>>'{counts,line_count}'='4' and x#>>'{counts,line_loads}'='2' and x#>>'{counts,line_checks}'='6'
  and x#>>'{counts,recipient_labels}'='11' and x#>>'{counts,missing_scans}'='5' and x#>>'{counts,surplus_labels}'='1'
  from (select public.gc_work_queue('{"filter":"lines"}') x) b),'six visible checks, four cargo lines, two loads');
select fixture.check_ok((select x->>'total'='2' and jsonb_array_length(x->'rows')=3
  and x#>>'{rows,0,kind}'='recipient' and x#>>'{rows,1,kind}'='shortage'
  and x#>>'{rows,0,line_tasks}'='2' and x#>>'{rows,1,line_tasks}'='2' and x#>>'{rows,2,line_tasks}'='1'
  and x#>>'{rows,0,subject}'=x#>>'{rows,1,subject}' and x#>>'{rows,2,subject}'<>x#>>'{rows,1,subject}'
  from (select fixture.lookup('GC-244-AABBCCDD0022-C001','{"filter":"lines"}') x) b),
  'one mixed carton gives both lines, including both tasks on one line');
select fixture.check_ok((select x->>'total'='1' and x#>>'{rows,0,kind}'='shortage'
  and x::text !~ 'TEST-STICKER|"kind": "cost"|private|tracking_number'
  from (select fixture.lookup('JTE-USR-TEST','{"filter":"lines"}') x) b),'grouped search discloses no unrelated labels, names or costs');
select fixture.check_ok(public.gc_work_queue(jsonb_build_object('filter','lines','load_id',fixture.id(101)))->>'total'='1'
  and public.gc_work_queue('{"filter":"lines","branch":"hawler"}')#>>'{counts,line_checks}'='2',
  'line totals follow the selected load and branch');
select fixture.login(3);
select fixture.check_ok((select x->>'total'='2' and x#>>'{counts,line_checks}'='2'
  and not exists(select from jsonb_array_elements(x->'rows') t where t->>'scope'<>'dubai')
  and x#>>'{rows,0,line_tasks}'='1' and x#>>'{rows,1,line_tasks}'='1'
  and x#>>'{counts,missing_scans}'='0' from (select public.gc_work_queue('{"filter":"lines"}') x) b),
  'Dubai sees no Erbil checks even on the same line');
select fixture.login(8);
select fixture.check_ok((select x->>'total'='2' and x#>>'{counts,line_checks}'='2'
  and not exists(select from jsonb_array_elements(x->'rows') t where t->>'scope'<>'hawler')
  and x#>>'{counts,recipient_labels}'='0' from (select public.gc_work_queue('{"filter":"lines"}') x) b),
  'Erbil sees no origin checks even on the same line');
select fixture.login(4);
select fixture.check_ok((select x->>'total'='0' and x->'rows'='[]'::jsonb and x#>>'{counts,line_checks}'='0'
  from (select public.gc_work_queue('{"filter":"lines"}') x) b),'finance gains no label access');
select fixture.login(1);
select fixture.check_ok(fixture.lookup('STK-TEST-1')->>'total'='2' and
  fixture.lookup('STK-TEST-1')#>>'{rows,0,subject}'=fixture.id(200)::text and
  fixture.lookup('STK-TEST-10')#>>'{rows,0,subject}'=fixture.id(201)::text,'prefix collisions never resolve to another line');
select fixture.check_ok(fixture.lookup('STK-TEST-1','{"filter":"recipients"}')->>'total'='1'
  and fixture.lookup('STK-TEST-1','{"filter":"warehouse"}')#>>'{rows,0,kind}'='shortage','filter keeps just the relevant open work');
select fixture.check_ok(fixture.lookup('JTE-USR-TEST')->>'total'='1'
  and fixture.lookup('JTE-USR-TEST','{"filter":"finance"}')->>'total'='0','no costs via a waybill on the same line');
select fixture.check_ok(fixture.lookup('GC-244-AABBCCDD0022-C001')->>'total'='3'
  and fixture.lookup('GC-244-AABBCCDD0022-C001','{"filter":"recipients"}')->>'total'='2','one result per task in a mixed carton');
select fixture.check_ok(fixture.lookup('GC-244-AABBCCDD0033-C001')->>'total'='0','retired outer label has no match');
select fixture.check_ok(fixture.lookup('STK-TEST-1',jsonb_build_object('load_id',fixture.id(101)))->>'total'='0'
  and fixture.lookup('STK-TEST-1','{"branch":"hawler"}')#>>'{counts,recipient_labels}'='0','load and branch apply before totals');
select fixture.check_ok(fixture.lookup('STK-TEST-1')::text !~ 'First|private|TEST-R1|tracking_number|Second|STK-TEST-2','search returns no names or unrelated labels');
select fixture.check_ok(fixture.work('detail','recipient',200,'{"tracking":"STK-TEST-1"}')->>'tracking'='STK-TEST-1','detail rechecks the match');
select fixture.denied($q$select fixture.work('detail','recipient',201,'{"tracking":"STK-TEST-1"}')$q$,'gc_unavailable','unrelated case rejected');
select fixture.denied($q$select fixture.work('detail','recipient',200,'{"tracking":"STK-TEST-1","branch":"hawler"}')$q$,'gc_unavailable','branch constraint applies to details');
select fixture.denied($q$select fixture.work('detail','cost',202,'{"tracking":"JTE-USR-TEST"}')$q$,'gc_unavailable','no financial metadata through the lookup');
select fixture.denied($q$select fixture.lookup('GC-244')$q$,'gc_invalid','bare customer code');
select fixture.denied($q$select fixture.lookup('STK%')$q$,'gc_invalid','no wildcard patterns');
select fixture.denied($q$select fixture.lookup(null)$q$,'gc_invalid','no null lookup');
select fixture.denied($q$select fixture.lookup(repeat('A',61))$q$,'gc_invalid','limit code length');
select fixture.denied($q$select public.gc_work_queue('{"tracking":123456}')$q$,'gc_invalid','preserve leading zeroes');
select fixture.denied($q$select fixture.lookup('STK-TEST-1','{"action":"assign"}')$q$,'gc_invalid','read lookup cannot be a write');
select fixture.login(3);
select fixture.check_ok(fixture.lookup('STK-TEST-1')->>'total'='1' and fixture.lookup('STK-TEST-1')#>>'{rows,0,kind}'='recipient','origin sees its own recipient');
select fixture.check_ok(fixture.lookup('TEST-CN')->>'total'='0' and
  (fixture.lookup('TEST-CN')-array['tracking','checked_at'])=(fixture.lookup('UNKNOWN')-array['tracking','checked_at']),
  'absent and out-of-branch labels are indistinguishable');
select fixture.login(8);
select fixture.check_ok(fixture.lookup('STK-TEST-1')->>'total'='1' and fixture.lookup('STK-TEST-1')#>>'{rows,0,kind}'='shortage',
  'Erbil sees only its receipt check');
select fixture.login(4);
select fixture.check_ok(fixture.lookup('JTE-USR-TEST')->>'total'='0','no warehouse access via a financial role');
select fixture.login(1);
reset role;
update public.cargo_parcels set tracking_number='STK-REPRINTED' where tracking_number='STK-TEST-1';
set local role authenticated;
select fixture.denied($q$select fixture.work('detail','recipient',200,'{"tracking":"STK-TEST-1"}')$q$,'gc_unavailable','label changed after search');
reset role;
select fixture.check_ok(not exists(select 1 from private.gc_work_events)
 and (select count(*)=13 from public.cargo_parcels),'lookups never receive, assign, deliver, or approve');
set local role authenticated;
select fixture.assign('recipient',200,901,3);
select fixture.check_ok((fixture.work('detail','recipient',200)#>>'{row,facts,last_action_at}')::timestamptz >= current_timestamp
  and (fixture.work('detail','recipient',200)#>>'{row,facts,source_at}')::timestamptz = current_timestamp - interval '49 hours',
  'assignment time and cargo line age are distinct');
select fixture.login(3);
select fixture.move('propose','recipient',200,902,'{"document_ref":"TEST-908"}');
select fixture.login(1);
select fixture.move('approve','recipient',200,903);
select fixture.check_ok(fixture.lookup('STK-REPRINTED','{"filter":"recipients"}')->>'total'='0'
  and fixture.lookup('STK-REPRINTED','{"filter":"reviewed"}')->>'total'='1'
  and public.gc_work_queue('{}')#>>'{counts,recipient_labels}'='7','independent review moves the task without counting its labels twice');
select fixture.check_ok((select x->>'total'='1' and jsonb_array_length(x->'rows')=1 and x#>>'{rows,0,kind}'='shortage'
  from (select fixture.lookup('STK-REPRINTED','{"filter":"lines"}') x) b),'one independent review leaves the other check visible');
reset role;
insert into public.cargo_load_items(id,load_id,customer_label,boxes,pieces,item_type)
select fixture.id(2000+n),fixture.id(100),'Synthetic '||n,1,1,'general' from generate_series(1,21) n;
insert into public.gc_warehouse_flags
select 'missing',fixture.id(100),'DU-T1','dubai',fixture.id(2000+n),null,null,25,0,null::int from generate_series(1,21) n
union all
select 'extra',fixture.id(100),'DU-T1','dubai',fixture.id(2000+n),null,null,1,25,null from generate_series(1,21) n;
set local role authenticated;
select fixture.check_ok((with pages as materialized (
    select i,public.gc_work_queue(jsonb_build_object('filter','lines','page',i)) x from generate_series(0,3) i
  ), flat as (
    select i,t->>'subject' as item from pages cross join lateral jsonb_array_elements(x->'rows') t
  )
  select (select bool_and(x->>'total'='25') from pages) and count(*)=68 and count(distinct item)=25
    and count(distinct (i,item))=25 and count(distinct item) filter(where i=0)=12
    and count(distinct item) filter(where i=1)=12 and count(*) filter(where i=2)=1 and count(*) filter(where i=3)=0
  from flat),'25 lines stay intact across three pages, 68 tasks exactly once');
-- A link for the last entry must identify its real page even if older entries arrive.
reset role;
insert into public.ledger_cash_entries(id,entry_date,amount,currency,source_ref,direction)
 select fixture.id(7000+n),current_date-1,20,'USD','TEST-'||n,'in' from generate_series(1,51) n;
insert into public.gc_cost_gaps(id,load_id,load_code,origin,status,item_type,billing_unit,quantity_missing,price_missing,carrier_missing)
 select fixture.id(8000+n),fixture.id(100),'AU-'||n,'dubai','closed','general','kg',true,true,false
 from generate_series(1,26) n;
set local role authenticated;
select fixture.check_ok(fixture.work('detail','cash',401)#>>'{row,facts,review_page}'='2'
  and (fixture.work('detail','cash',401)#>>'{row,facts,source_at}')::timestamptz=current_timestamp-interval '30 minutes',
  'older cash entries put the current receipt on page three');
select fixture.check_ok(fixture.work('detail','cost',202)#>>'{row,facts,review_page}'='1',
  'closed loads precede current gaps on the cost board');
select fixture.check_ok(not exists(select 1 from jsonb_array_elements(public.gc_work_queue('{"filter":"finance"}')->'rows') row
  where (row->'facts')?'review_page'),'queue list does not compute finance page hints');
reset role;
select fixture.check_ok((select count(*)=3 from private.gc_work_events)
  and (select count(*)=13 from public.cargo_parcels),'grouping recorded no new receipts or events');
rollback;
