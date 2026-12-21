-- Isolated fixture. Work assignments do not alter an outstanding receipt.
\ir support/work-fixture.sql
create table public.gc_warehouse_flags(kind text,load_id uuid,code text,origin text,item_id uuid,
 gc_code text,tracking text,expected bigint,actual bigint,days integer);
insert into public.gc_warehouse_flags values
 ('missing',fixture.id(100),'DU-T1','dubai',fixture.id(202),'GC-244',null,8,6,null),
 ('extra',fixture.id(101),'CN-T1','china',fixture.id(203),'GC-244',null,1,2,null);
\ir ../supabase/migrations/20261221012822_carton_discrepancies.sql
set local role authenticated;
select fixture.login(1);
select fixture.check_ok(fixture.work('detail','shortage',202)#>>'{row,facts,actual}'='6','source quantity');
select fixture.check_ok(fixture.work('detail','overage',203)#>>'{row,scope}'='china','excess assigned to origin');
select fixture.check_ok((public.gc_work_queue('{"action":"list","filter":"warehouse"}')->>'total')::int>=2,'warehouse filter');
select fixture.login(3);
select fixture.denied('select fixture.work(''detail'',''shortage'',202)','42501','foreign branch cannot inspect Erbil');
select fixture.login(1);
select fixture.assign('shortage',202,821,8);
select fixture.assign('overage',203,822,5);
select fixture.login(8);
select fixture.check_ok((fixture.work('detail','shortage',202)->>'mine')::boolean,'Erbil assignee');
select fixture.denied('select fixture.move(''propose'',''shortage'',202,823)','gc_source_only','cannot close a case by hiding a shortfall');
reset role;
update public.gc_warehouse_flags set actual=7 where kind='missing';
set local role authenticated;
select fixture.login(8);
select fixture.check_ok(fixture.work('detail','shortage',202)#>>'{row,state}'='assigned','progress keeps assignee');
reset role;
delete from public.gc_warehouse_flags where kind='missing';
select fixture.check_ok((select count(*)=1 from private.gc_work_events where kind='shortage'),'past events preserved');
set local role authenticated;
select fixture.login(1);
select fixture.denied('select fixture.work(''detail'',''shortage'',202)','gc_unavailable','source resolution retires the case');
select fixture.check_ok(fixture.work('detail','overage',203)#>>'{row,state}'='assigned','different case survives');
reset role;
rollback;
