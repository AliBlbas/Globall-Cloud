-- createdb gc_work_test && psql -Xq -d gc_work_test -f tests/operational-queue.sql
\ir support/work-fixture.sql
select fixture.check_ok((select count(*)=2 and sum((facts->>'stickers')::int)=10 from private.gc_work_recipients(null) where kind='recipient'),'ten stickers grouped by two recipient lines');
select fixture.check_ok((select count(*)=1 and bool_and(subject=fixture.id(203)) from private.gc_work_recipients(null) where kind='mismatch'),'GC-2441 must not match GC-244 while digits and spacing normalise');
select fixture.check_ok((select count(*)=1 from private.gc_work_sources(null) where kind='proof'),'one missing handover, accepts both supported evidence formats');
select fixture.check_ok((select count(*)=1 from private.gc_work_sources(null) where kind='inventory'),'only open stocktake');
select fixture.check_ok((select count(*)=1 from private.gc_work_sources(null) where kind='stock' and facts->>'extra'='1' and facts->>'missing'='1'),'closed stocktakes only if discrepant');
select fixture.check_ok((select relrowsecurity from pg_class where oid='private.gc_work_events'::regclass) and not exists(
 select 1 from unnest(array['anon','authenticated','service_role']) z where has_table_privilege(z,'private.gc_work_events','select,update,delete,insert,truncate')
   or has_function_privilege(z,'private.gc_work_sources(uuid,uuid,text)','execute')),'no direct read or write to private review history');
-- A large manifest on one load must not affect a scan on another.
-- The final carton has a longer code that still starts with GC-244.
savepoint large_load;
create index test_parcel_item on public.cargo_parcels(item_id,kind);
insert into public.cargo_loads values(fixture.id(103),'CN-TEST','china','receiving');
insert into public.cargo_load_items(id,load_id,directory_customer_id,gc_code,customer_label,boxes,pieces,item_type)
 select fixture.id(n+1000), fixture.id(103),fixture.id(80),'GC-244','GC-244',8,0,'Fixture'
 from generate_series(1,2500)n;
insert into public.cargo_parcels(id,item_id,load_id,directory_customer_id,tracking_number,kind,gc_code,carton_no,carton_total)
 select fixture.id(10000+8*i+n),fixture.id(1000+i),fixture.id(103),fixture.id(80),'TEST-P-'||i||'-'||n,'sticker','GC-244',n,8
 from generate_series(1,2500)i,generate_series(1,8)n;
analyze public.cargo_parcels;
analyze public.cargo_load_items;
set local role authenticated;
select fixture.login(1);
select fixture.check_ok(public.gc_work_queue('{}')->>'total'='9','20k correct stickers do not manufacture a queue entry');
select fixture.check_ok(fixture.work('detail','recipient',200)#>>'{row,state}'='new','detail stays scoped');
select fixture.check_ok(public.gc_work_queue(jsonb_build_object('load_id',fixture.id(103)))->>'total'='0','load clear');
select fixture.check_ok(public.gc_work_queue(jsonb_build_object('load_id',fixture.id(100)))->>'total'='3','Dubai result isolated');
reset role;
update public.cargo_parcels set gc_code='GC-2441' where id=fixture.id(10000+8*2500+8);
set local role authenticated;
select fixture.login(5);
select fixture.check_ok(public.gc_work_queue('{"filter":"recipients"}')->>'total'='2','one wrong digit among 20k triggers review');
select fixture.check_ok(fixture.work('detail','mismatch',3500)#>>'{row,kind}'='mismatch','correct mismatch on last of 20k');

reset role;
insert into public.cargo_parcels(id,item_id,load_id,tracking_number,kind)
 select fixture.id(70000+n),fixture.id(200),fixture.id(100),'ZZ-LAST-'||lpad(n::text,3,'0'),'sticker' from generate_series(1,149)n;
set local role authenticated;
select fixture.login(3);
select fixture.check_ok(jsonb_array_length(fixture.work('detail','recipient',200)#>'{details,units}')=153
 and fixture.work('detail','recipient',200)#>>'{details,units,152,tracking_number}'='ZZ-LAST-149','no code dropped after 100 labels');
rollback to savepoint large_load;

savepoint bad_account;
update auth.users set banned_until=now()+interval '3 days' where id=fixture.id(3);
insert into public.customer_directory(id,auth_user_id) values (fixture.id(81),fixture.id(7));
set local role authenticated;
select fixture.login(1);
select fixture.check_ok(not exists (select 1 from jsonb_array_elements(fixture.work('detail','recipient',200)->'choices') p
  where (p->>'id')::uuid in (fixture.id(3),fixture.id(7))),'exclude disabled and customer accounts from the list of staff');
select fixture.denied($q$select fixture.assign('recipient',200,947,3)$q$,'42501','blocked user cannot be assigned');
select fixture.denied($q$select fixture.assign('recipient',200,947,7)$q$,'42501','linked customer cannot be assigned');
select fixture.login(3);
select fixture.denied('select public.gc_work_queue(''{}'')','42501','blocked user cannot read the register');
select fixture.login(7);
select fixture.denied('select public.gc_work_queue(''{}'')','42501','customer cannot read the register');
rollback to savepoint bad_account;
-- A fixed role alone cannot defeat a stale or narrower branch assignment.
savepoint check_scope;
update public.staff set branch='china' where id=fixture.id(3);
update public.staff set branch='erbil' where id=fixture.id(4);
update public.staff set branch='uae' where id=fixture.id(2);
update public.staff set branch='' where id=fixture.id(7);
set local role authenticated;
select fixture.login(3);
select fixture.check_ok(public.gc_work_queue('{}')->>'total'='0','mismatched fixed depot is denied');
select fixture.login(4);
select fixture.check_ok(public.gc_work_queue('{}')->>'total'='0','scoped accountant cannot access unknown cash or a distant cost');
select fixture.check_ok(public.gc_work_queue(jsonb_build_object('load_id',fixture.id(100)))->>'total'='0','scoped accountant cannot inspect other origins');
select fixture.login(2);
select fixture.check_ok(public.gc_work_queue('{}')->>'total'='3','manager branch alias does not widen access');
select fixture.login(7);
select fixture.check_ok(public.gc_work_queue('{}')->>'total'='0','empty depot denies all queue reads');
rollback to savepoint check_scope;
set local role anon;
select fixture.denied('select public.gc_work_queue(''{}'')','42501','anonymous blocked');
set local role authenticated;
select fixture.denied('select public.gc_work_queue(''{}'')','42501','no identity blocked');
select fixture.login(1);
select fixture.check_ok(public.gc_work_queue('{}')->>'total'='9','manager sees all active items');
select fixture.check_ok(public.gc_work_queue('{"filter":"recipients"}')#>>'{counts,recipients}'='3','manager sees cross-branch counts');
select fixture.check_ok(public.gc_work_queue('{"branch":"dubai"}')->>'total'='3','correct branch scope');
select fixture.login(3);
select fixture.check_ok(public.gc_work_queue(jsonb_build_object('filter','recipients','load_id',fixture.id(100)))->>'total'='2','two recipient checks before dispatch');
select fixture.check_ok(public.gc_work_queue(jsonb_build_object('load_id',fixture.id(101)))->>'total'='0','foreign load unavailable');
select fixture.check_ok(public.gc_work_queue('{}')->>'total'='2','origin can see only their two unresolved recipients');
select fixture.check_ok(public.gc_work_queue('{}')::text !~ 'First|TEST-R1|CN-T1|quantity|STK-TEST','no raw names, tracking, money or foreign branch in list');
select fixture.check_ok(jsonb_array_length(fixture.work('detail','recipient',200)#>'{details,units}')=4,'details include exactly the line stickers');
select fixture.denied($q$select fixture.work('detail','cash',401)$q$,'42501','warehouse cannot see a receipt');
select fixture.denied($q$select fixture.work('detail','mismatch',203)$q$,'42501','other warehouse blocked');
select fixture.denied($q$select public.gc_work_queue('{"action":"history"}')$q$,'42501','warehouse cannot read management history');
select fixture.denied($q$select fixture.assign('recipient',200,901,2)$q$,'42501','only management can delegate');
select fixture.login(6);
select fixture.denied($q$select public.gc_work_queue('{}')$q$,'42501','drivers use their own trips only');
select fixture.login(4);
select fixture.check_ok(public.gc_work_queue('{}')->>'total'='2','accountant sees only unbranched cash and cost gaps');
select fixture.check_ok(public.gc_work_queue(jsonb_build_object('filter','recipients','load_id',fixture.id(100)))->>'total'='0','accountant cannot inspect the private recipients of this load');
select fixture.check_ok(fixture.assign('cash',401,902,4)->>'saved'='true','accountant can claim a receipt');
select fixture.denied($q$select fixture.move('propose','cash',401,992)$q$,'gc_source_only','cannot mark cash reconciled from queue');
select fixture.login(1);
select fixture.denied($q$select fixture.assign('recipient',200,903,5)$q$,'42501','cannot delegate outside warehouse scope');
select fixture.denied($q$select fixture.assign('recipient',200,903,4)$q$,'42501','cannot assign recipient to accountant');
select fixture.denied($q$select fixture.move('assign','recipient',200,903,jsonb_build_object('responsible',fixture.id(3),'deadline','2021-03-02T09:00:00Z'))$q$,'gc_invalid','no expired deadline');
select fixture.check_ok(fixture.assign('recipient',200,903,3)->>'revision'='1','assign with deadline');
select fixture.check_ok(fixture.work('detail','recipient',200)#>>'{row,state}'='assigned','opening does not close a task');
select fixture.denied($q$select fixture.move('propose','recipient',200,904,'{"document_ref":"RCP-101"}')$q$,'42501','manager cannot propose for another staff member');
select fixture.login(3);
select fixture.check_ok(public.gc_work_queue('{"filter":"mine"}')->>'total'='1','my tasks');
select fixture.denied($q$select fixture.move('propose','recipient',200,904,'{"document_ref":"GC-244"}')$q$,'gc_invalid','GC is not a unique receipt');
select fixture.denied($q$select fixture.move('propose','recipient',200,904,'{"document_ref":"RCP-101","confirmed":false}')$q$,'gc_invalid','explicit evidence confirmation');
select fixture.denied($q$select fixture.move('propose','recipient',200,904,'{"document_ref":"RCP-101","note":"https://example.invalid/private"}')$q$,'gc_invalid','no signed URLs in notes');
do $$ declare payload jsonb; begin
  payload:=fixture.snapshot('recipient',200)||jsonb_build_object('action','propose','request_id',fixture.id(904),
    'document_ref','rcp-101','note','Verified original paper record','confirmed',true);
  perform fixture.check_ok(public.gc_work_queue(payload)->>'replayed'='false','evidence recorded once');
  perform fixture.check_ok(public.gc_work_queue(payload)->>'replayed'='true','network retry replays exact acknowledgement');
  perform fixture.denied(format('select public.gc_work_queue(%L)',payload||'{"note":"different"}'::jsonb),'gc_conflict','same key different data');
  perform fixture.denied(format('select public.gc_work_queue(%L)',payload||jsonb_build_object('request_id',fixture.id(979))),'gc_conflict','stale revision');
end $$;
select fixture.check_ok(fixture.assign('recipient',201,905,3)->>'saved'='true','claim second row');
select fixture.denied($q$select fixture.assign('recipient',201,965,3)$q$,'42501','staff cannot keep postponing their own deadline');
select fixture.denied($q$select fixture.move('propose','recipient',201,906,'{"document_ref":"RCP-101"}')$q$,'gc_reference_used','same receipt cannot verify a different line');
select fixture.denied($q$select fixture.move('approve','recipient',200,907)$q$,'42501','staff cannot approve');
select fixture.login(2);
select fixture.check_ok(fixture.move('return','recipient',200,908)->>'saved'='true','second person can request correction');
select fixture.login(3);
select fixture.check_ok(fixture.move('propose','recipient',200,909,'{"document_ref":"RCP-101"}')->>'saved'='true','resubmit with same receipt for same subject');
select fixture.login(1);
select fixture.check_ok(fixture.move('approve','recipient',200,910)->>'revision'='5','independent AAL2 approval');
select fixture.check_ok(public.gc_work_queue('{"filter":"reviewed"}')->>'total'='1','verified separate from open');
select fixture.check_ok(public.gc_work_queue('{"filter":"recipients"}')->>'total'='2','verified row no longer pending');
select fixture.check_ok(public.gc_work_queue(jsonb_build_object('filter','recipients','load_id',fixture.id(100)))->>'total'='1','only one line was approved');
select fixture.check_ok(fixture.move('reopen','recipient',200,911)->>'revision'='6','reopening retains all history');
select fixture.check_ok(fixture.assign('recipient',200,912,1)->>'revision'='7','manager can reassign open item');
select fixture.check_ok(fixture.move('propose','recipient',200,913,'{"document_ref":"RCP-101"}')->>'revision'='8','manager proposal');
select fixture.denied($q$select fixture.move('approve','recipient',200,914)$q$,'42501','no self approval even for super admin');
reset role;
delete from auth.mfa_factors where user_id=fixture.id(2);
update auth.sessions set aal='aal1',factor_id=null where user_id=fixture.id(2);
set local role authenticated;
select fixture.login(2,'aal1');
select fixture.denied($q$select fixture.move('approve','recipient',200,914)$q$,'42501','manager needs MFA to approve');
reset role;
update auth.sessions set aal='aal2',factor_id=fixture.id(22) where user_id=fixture.id(2);
insert into auth.mfa_factors values(fixture.id(22),fixture.id(2),'verified','totp');
set local role authenticated;
select fixture.login(2);
select fixture.check_ok(fixture.move('approve','recipient',200,914)->>'saved'='true','new independent review');
select fixture.check_ok(jsonb_array_length(fixture.work('detail','recipient',200)->'events')=9,'full history');
reset role;
insert into public.cargo_parcels(id,item_id,load_id,tracking_number,kind)
 values(fixture.id(355),fixture.id(200),fixture.id(100),'NEW-TRACKING','carrier');
update public.ledger_cash_entries set branch='hawler' where id=fixture.id(401);
update private.gc_work_events set deadline=now()-interval '1 hour' where request_id=fixture.id(905);
set local role authenticated;
select fixture.login(1);
select fixture.check_ok(public.gc_work_queue(jsonb_build_object('filter','recipients','load_id',fixture.id(100)))->>'total'='2','changed source requires another review');
select fixture.check_ok(fixture.work('detail','recipient',200)#>>'{row,state}'='changed','added parcel invalidates earlier evidence');
select fixture.check_ok(public.gc_work_queue('{"filter":"late"}')->>'total'='1','late items from server time');
select fixture.check_ok(public.gc_work_queue('{"filter":"finance"}')->>'total'='1','reconciled cash removed only after native correction');
select fixture.check_ok(public.gc_work_queue('{"action":"history"}')::text like '%RCP-101%','history preserved when underlying facts change');
select fixture.check_ok(fixture.assign('mismatch',203,920,5)->>'saved'='true','can assign a discrepancy');
select fixture.denied($q$select fixture.move('approve','mismatch',203,921)$q$,'gc_source_only','conflicting GC cannot be waived');
select fixture.check_ok(public.gc_work_queue('{"page":1}')->>'total'='8','total survives empty page');
select fixture.denied($q$select public.gc_work_queue('{"filter":"other"}')$q$,'gc_invalid','invalid filters');
reset role;
select fixture.check_ok((select count(*)=9 from private.gc_work_events where subject=fixture.id(200)),'no duplicate events after retries');
select fixture.check_ok(not exists(select 1 from public.cargo_load_items where id=fixture.id(200) and gc_code is not null),'never invent a GC');
-- Exercise the same catalog-only guard used before a restore and in the
-- comparison job. The older owner-only case is in organization-owner.sql.
\ir ../supabase/migrations/20261219010339_owner_access_review.sql
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(:'gc_private_access_ok'::boolean,'combined private history and review access after restore');
savepoint drift;
-- A new Supabase template can grant EXECUTE directly on both public
-- wrappers. A schema-only dump does not override these extra grants.
grant execute on function public.gc_work_queue(jsonb) to anon,service_role;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'restore rejects unexpected template grants on the queue');
revoke execute on function public.gc_owner_control(text,uuid,timestamptz,text), public.gc_work_queue(jsonb) from public,anon,service_role;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(:'gc_private_access_ok'::boolean,'stripping the template grants preserves authenticated access and private history');
rollback to drift;
grant select (note) on private.gc_work_events to authenticated;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'restore rejects exposed review notes');
rollback to drift;
grant execute on function private.gc_work_recipients(uuid,uuid) to service_role;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'restore rejects exposed customer codes');
rollback to drift;
alter table private.gc_work_events disable row level security;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'restore rejects missing review RLS');
rollback to drift;
alter function public.gc_work_queue(jsonb) security definer;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'restore rejects changed review execution context');
rollback to drift;
revoke execute on function public.gc_work_queue(jsonb) from authenticated;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'restore rejects incomplete work grants');
rollback;
