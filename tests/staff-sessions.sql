-- createdb gc_work_test && psql -Xq -d gc_work_test -f tests/staff-sessions.sql
\ir support/staff-fixture.sql
\ir ../supabase/migrations/20261219085958_my_staff_sessions.sql
select fixture.check_ok(not has_function_privilege('anon','public.gc_my_staff_sessions()','execute')
 and not has_function_privilege('service_role','public.gc_my_staff_sessions()','execute')
 and not has_function_privilege('authenticated','private.gc_self_staff_id()','execute')
 and not has_table_privilege('authenticated','auth.sessions','select'),'no anonymous access or session table grants');
insert into auth.sessions(id,user_id,aal,refreshed_at,user_agent,ip)
 values (fixture.id(80),fixture.id(1),'aal1',now()-interval '2 hours','Android Chrome/99 PRIVATE-TEXT','192.0.2.7'),
        (fixture.id(81),fixture.id(2),'aal1',now(),'Windows','192.0.2.8');
insert into auth.sessions(id,user_id,aal,not_after,oauth_client_id)
 values (fixture.id(82),fixture.id(1),'aal1',now()-interval '1 day',null),
        (fixture.id(83),fixture.id(1),'aal1',null,fixture.id(96));
set local role authenticated;
select fixture.denied('select public.gc_my_staff_sessions()','42501','missing caller');
select fixture.login(1);
with data as (select public.gc_my_staff_sessions() r)
 select fixture.check_ok(r->>'total'='2' and r#>>'{sessions,0,current_session}'='true'
   and r#>>'{sessions,0,device}'='iphone' and r#>>'{sessions,1,browser}'='chrome'
   and r::text !~ '192\.0\.2|PRIVATE-TEXT|00000000-|@|Windows','self only, no headers, identifiers, expired sessions or OAuth grants') from data;
select fixture.login(1,'aal1');
select fixture.denied('select public.gc_my_staff_sessions()','42501','enrolled bearer must have aal2');
select fixture.login(1,'aal2',-2,jsonb_build_object('session_id',fixture.id(12)));
select fixture.denied('select public.gc_my_staff_sessions()','42501','cross-account session');
select fixture.login(1,'aal2',-2,'{"is_anonymous":true}');
select fixture.denied('select public.gc_my_staff_sessions()','42501','anonymous user');
select fixture.login(1,'aal2',-2,'{"client_id":"third-party"}');
select fixture.denied('select public.gc_my_staff_sessions()','42501','client token cannot review sessions');
reset role;
update auth.sessions set not_after=now() where id=fixture.id(12);
update public.staff set active=false where id=fixture.id(3);
update public.staff set is_active=false where id=fixture.id(4);
update auth.users set banned_until=now()+interval '1 day' where id=fixture.id(5);
insert into public.customer_directory values (fixture.id(6),'test');
delete from auth.mfa_factors where user_id=fixture.id(7);
update auth.sessions set aal='aal1',factor_id=null where user_id=fixture.id(7);
update auth.sessions set factor_id=null where user_id=fixture.id(8);
set local role authenticated;
do $$ declare n int; begin
  foreach n in array array[2,3,4,5,6,8] loop
    perform fixture.login(n);
    perform fixture.denied('select public.gc_my_staff_sessions()','42501','invalid identity '||n);
  end loop;
end $$;
select fixture.login(7,'aal1');
select fixture.check_ok(public.gc_my_staff_sessions()->>'total'='1','unenrolled staff can review their own active session');
reset role;
insert into auth.sessions(id,user_id,aal) select fixture.id(i),fixture.id(7),'aal1' from generate_series(100,129) i;
set local role authenticated;
with data as (select public.gc_my_staff_sessions() r)
 select fixture.check_ok(r->>'total'='31' and jsonb_array_length(r->'sessions')=20
   and r#>>'{sessions,0,current_session}'='true','total stays accurate after the detail limit') from data;
reset role;
delete from auth.sessions where id=fixture.id(17);
set local role authenticated;
select fixture.denied('select public.gc_my_staff_sessions()','42501','signed-out session denied before JWT expiry');
rollback;
