\ir support/erbil-fixture.sql
-- Exact 24-hour intervals. Date of the last preference never resets the first receipt.
insert into public.cargo_loads(id,load_code,origin,status,arrived_at)
  select fixture.id(1000+n),'T-'||n,'dubai','arrived',now() from generate_series(0,6) n;
insert into public.cargo_load_items(id,load_id,boxes,pieces,directory_customer_id,gc_code,customer_label,item_type,erbil_arrived_at)
  select fixture.id(1100+n),fixture.id(1000+n),1,1,fixture.id(71),'GC-340','Sample','Pilot',
   now()-make_interval(hours=>(array[0,71,72,168,336,360,408])[n+1]) from generate_series(0,6) n;
set local role service_role;
select fixture.save(1101,1201,fixture.form(1101,'forward'));
select fixture.save(1103,1203,fixture.form(1103,'pickup'));
select fixture.save(1104,1204,fixture.form(1104,'hold'));
reset role;
create function fixture.follow(tab text default 'all',days int default 0,city text default '',q text default '',actor int default 8)
returns jsonb language sql as $$
  select public.gc_erbil_board_v2(fixture.id(actor),tab,city,q,0,days)
$$;
set local role anon;
select fixture.denied('select * from public.gc_erbil_followup_v1','42501','private worklist');
set local role authenticated;
select fixture.denied('select fixture.follow()','42501','no direct public access');
set local role service_role;
select fixture.denied('select fixture.follow(''all'',0,'''','''',3)','gc_forbidden','wrong warehouse cannot see alerts');
select fixture.denied('select public.gc_erbil_attention_v1(fixture.id(4))','gc_forbidden','no finance access');
select fixture.denied('select fixture.follow(''all'',1)','gc_invalid','reject unrecognised thresholds');
select fixture.check_ok(fixture.follow() @> '{"total":7,"ages":{"0":7,"3":5,"7":4,"14":3},"counts":{"review":5,"unsent":1,"waiting":4,"hold":1}}',
  '3, 7 and 14 days counted from first receipt. An ordinary hold is excluded from follow-up');
select fixture.check_ok(public.gc_erbil_attention_v1(fixture.id(8))='{"review":5}','badge agrees with queue and contains only a count');
select fixture.check_ok(fixture.follow('all',14) @> '{"total":3}' and fixture.follow('hold',14)->>'total'='1'
  and fixture.follow('review',14)->>'total'='2' and fixture.follow('waiting',3)->>'total'='3','age filter composes with work type');
select fixture.check_ok(fixture.follow('review')#>>'{rows,0,load_code}'='T-6' and fixture.follow('review')#>>'{rows,0,attention}'='undecided',
  'oldest outstanding choice first');
select fixture.check_ok(fixture.follow('unsent',0,'Duhok','gc340')#>>'{rows,0,attention}'='unsent'
  and fixture.follow('unsent',3)->>'total'='0','city search and actionable forward filter');
select fixture.check_ok(fixture.follow()::text not like '%Example Street%' and fixture.follow()::text not like '%+964%',
  'no recipient contact information in response');
update public.cargo_load_items set erbil_arrived_at=now() where id=fixture.id(1100);
reset role;
update public.gc_erbil_requests set created_at=now()-interval '1 hour' where id=fixture.id(1204);
set local role service_role;
select fixture.check_ok(fixture.follow('next')#>>'{rows,0,attention}'='new_load'
  and fixture.follow('review')->>'total'='6','hold enters follow-up when a later load arrives');
rollback;
