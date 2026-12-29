-- Only on a fresh, disposable local PostgreSQL cluster, e.g.
-- createdb gc_owner_test && psql -Xq -d gc_owner_test -f tests/organization-owner.sql
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() !~ '^gc_owner_test[0-9]*$' or inet_server_addr() is not null
    then raise exception 'Use an empty local gc_owner_test database via a Unix socket'; end if;
end $$;

create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema private;
create schema fixture;
grant usage on schema auth, private, fixture to anon, authenticated, service_role;

create function fixture.id(n int) returns uuid language sql immutable as
  $$ select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function fixture.check_ok(ok boolean,label text) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'FAIL: %',label; end if;
  raise notice 'PASS %',label;
end $$;
create function fixture.denied(stmt text,want text,label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate=want or sqlerrm=want then raise notice 'PASS %',label; return; end if;
    raise exception 'FAIL: %, expected %, received % (%)',label,want,sqlerrm,sqlstate;
  end;
  raise exception 'FAIL: %, unexpectedly succeeded',label;
end $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
create function auth.uid() returns uuid language sql stable as
  $$ select (auth.jwt()->>'sub')::uuid $$;
-- Synthetic signed claim shapes and session rows. No application secrets.
create function fixture.login(n int, level text default 'aal2', age_seconds int default -2, extra jsonb default '{}')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (jsonb_build_object(
    'sub',fixture.id(n),'session_id',fixture.id(n+10),'aal',level,
    'role','authenticated','is_anonymous',false,
    'amr',jsonb_build_array(jsonb_build_object('method','totp',
      'timestamp',floor(extract(epoch from clock_timestamp()))::bigint - age_seconds))
  )||extra)::text,true);
end $$;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
  is_anonymous boolean default false, banned_until timestamptz, deleted_at timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid,aal text,factor_id uuid,
  not_after timestamptz,oauth_client_id uuid);
create table auth.mfa_factors(id uuid primary key,user_id uuid,status text,factor_type text);
create table public.staff(id uuid primary key references auth.users(id) on delete cascade,
  full_name text, role text, branch text, email text, is_active boolean not null default true,
  active boolean, updated_at timestamptz not null default now());
create table public.customer_directory(auth_user_id uuid, label text);
create table public.staff_activity_log(staff_id uuid,staff_name text,action text not null,target_id text,details text);
create function private.is_super_admin() returns boolean language sql stable security definer as
  $$ select exists(select 1 from public.staff where id=auth.uid() and role='super_admin' and active and is_active) $$;
-- Model the two existing operations in the shared application. They retain
-- their existing authorization logic, subject, signatures and client grants.
create function public.super_admin_set_staff_role(subject uuid, newrole text, newbranch text)
returns jsonb language plpgsql security definer as $$
begin
  if not private.is_super_admin() then raise exception 'existing authority required'; end if;
  update public.staff set role=newrole,branch=coalesce(newbranch,branch),updated_at=clock_timestamp() where id=subject;
  return '{"updated":true}'::jsonb;
end $$;
create function public.super_admin_set_staff_status(subject uuid, enabled boolean)
returns jsonb language plpgsql security definer as $$
begin
  if not private.is_super_admin() then raise exception 'existing authority required'; end if;
  update public.staff set is_active=enabled,active=enabled,updated_at=clock_timestamp() where id=subject;
  return '{"updated":true}'::jsonb;
end $$;
revoke all on function public.super_admin_set_staff_role(uuid,text,text),public.super_admin_set_staff_status(uuid,boolean) from public;
grant execute on function public.super_admin_set_staff_role(uuid,text,text),public.super_admin_set_staff_status(uuid,boolean) to authenticated;
grant select on public.staff,public.staff_activity_log to authenticated;
grant select,insert,update on public.staff to service_role;
alter table public.staff enable row level security;
create policy staff_access_select on public.staff for select to authenticated using (true);
create temp table existing_access as select oid,relacl from pg_class where relnamespace='public'::regnamespace;
insert into auth.users(id,email,email_confirmed_at)
  select fixture.id(n),'user'||n||'@example.test',now() from generate_series(1,9) n;
insert into public.staff(id,full_name,role,branch,email,active)
  select fixture.id(n),'Test '||n,case when n in(1,2,7) then 'super_admin' when n in(3,4,5) then 'admin' else 'warehouse' end,
    case when n=5 then 'erbil' else 'all' end,'user'||n||'@example.test',true from generate_series(1,7) n;
insert into auth.sessions select fixture.id(n+10),fixture.id(n),'aal2',fixture.id(n+20),null,null from generate_series(1,7) n;
insert into auth.mfa_factors select fixture.id(n+20),fixture.id(n),'verified','totp' from unnest(array[1,2,3,5]) n;

-- Start with the legacy browser grants. Staff changes must go through
-- the account service or the existing protected owner operations.
grant insert,update,delete on public.staff to authenticated;
create policy staff_access_insert_admin on public.staff for insert to authenticated with check (true);
create policy staff_access_update_admin on public.staff for update to authenticated using (true);
create policy staff_access_delete_admin on public.staff for delete to authenticated using (true);
\ir ../supabase/migrations/20261229112940_staff_directory_managed_writes.sql
\ir ../supabase/migrations/20261229112940_staff_directory_managed_writes.sql
set local role authenticated;
select fixture.login(3);
select fixture.check_ok((select count(*) from public.staff)=7,'the directory is still readable');
select fixture.denied($q$update public.staff set is_active=false where id=fixture.id(1)$q$,'42501','no direct admin edit of a super admin');
select fixture.denied($q$update public.staff set role='super_admin' where id=fixture.id(3)$q$,'42501','no direct self-promotion');
select fixture.denied($q$insert into public.staff(id,role) values(fixture.id(8),'admin')$q$,'42501','no direct staff creation');
select fixture.denied($q$delete from public.staff where id=fixture.id(1)$q$,'42501','no direct staff deletion');
reset role;
savepoint service_path;
set local role service_role;
insert into public.staff(id,role,active) values(fixture.id(8),'warehouse',true);
update public.staff set branch='dubai' where id=fixture.id(8);
select fixture.check_ok((select branch='dubai' from public.staff where id=fixture.id(8)),'account service can still create and edit staff');
rollback to service_path;

\ir ../supabase/migrations/20261219010339_owner_access_review.sql

-- Also test the metadata-only check used by the restore drill. Each
-- simulated difference is confined to this rollback-only fixture.
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(:'gc_private_access_ok'::boolean,'a fresh access schema passes the restore check');
savepoint drift;
grant select (subject_id) on private.gc_access_history to authenticated;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'column grants fail the restore check');
rollback to drift;
grant execute on function private.gc_appoint_owner(uuid,text,text) to service_role;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'exposed appointments fail the restore check');
rollback to drift;
alter table private.gc_organization_owner disable row level security;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'missing row security fails the restore check');
rollback to drift;
grant execute on function public.gc_owner_control(text,uuid,timestamptz,text) to public;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'anonymous execution fails the restore check');
rollback to drift;
revoke execute on function private.gc_owner_control(text,uuid,timestamptz,text) from authenticated;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'an unusable authenticated wrapper fails the restore check');
rollback to drift;
alter function public.gc_owner_control(text,uuid,timestamptz,text) security definer;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'a changed wrapper execution context fails the restore check');
rollback to drift;
grant usage on sequence private.gc_access_history_id_seq to anon;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'exposed audit sequence fails the restore check');
rollback to drift;
grant truncate on private.gc_organization_owner to authenticated;
\ir ../scripts/backup/restored-access.sql
select fixture.check_ok(not :'gc_private_access_ok'::boolean,'table privileges fail the restore check');
rollback to drift;
release savepoint drift;

-- Only the database operator can appoint. No default grant, first-login claim,
-- client-side role setting, access via service API or grant via address alone.
set local role anon;
select fixture.denied('select public.gc_owner_control()','42501','anonymous role cannot request status');
set local role service_role;
select fixture.denied('select public.gc_owner_control()','42501','server API key cannot impersonate owner');
select fixture.denied('select * from private.gc_organization_owner','42501','no membership export to service API');
select fixture.denied($q$select private.gc_appoint_owner(fixture.id(1),'user1@example.test','Setup')$q$,'42501','no service appointment');
set local role authenticated;
select fixture.login(1);
select fixture.check_ok(public.gc_owner_control()='{"state":"standard"}'::jsonb,'no first super admin claim');
select fixture.denied($q$select public.gc_owner_control('accept')$q$,'42501','no self-nomination');
select fixture.denied($q$select private.gc_appoint_owner(fixture.id(1),'user1@example.test','Setup')$q$,'42501','no authenticated appointment');
select fixture.check_ok(has_function_privilege('public.super_admin_set_staff_role(uuid,text,text)','execute')
  and has_function_privilege('public.super_admin_set_staff_status(uuid,boolean)','execute'),'existing API permissions unchanged');
reset role;
select fixture.denied($q$select private.gc_appoint_owner(fixture.id(1),'user2@example.test','Setup')$q$,'gc_ineligible_account','operator must match both independent identity fields');
select fixture.denied($q$select private.gc_appoint_owner(fixture.id(3),'user3@example.test','Setup')$q$,'gc_ineligible_account','existing all-branch super admin required');
select fixture.denied($q$select private.gc_appoint_owner(fixture.id(7),'user7@example.test','Setup')$q$,'gc_existing_mfa_required','second factor must predate the appointment');
select fixture.denied($q$select private.gc_appoint_owner(fixture.id(1),'user1@example.test','  ')$q$,'gc_invalid_appointment','appointment requires an audit reason');
select private.gc_appoint_owner(fixture.id(1),'User1@example.test','Verified appointment');
select fixture.denied($q$select private.gc_appoint_owner(fixture.id(2),'user2@example.test','Another')$q$,'23505','one organization owner');

set local role authenticated;
select fixture.login(2,'aal2',-2,'{"user_metadata":{"role":"owner","owner":true},"app_metadata":{"can_manage":true}}');
select fixture.check_ok(public.gc_owner_control()='{"state":"standard"}'::jsonb,'peer can check only their own status');
select fixture.denied($q$select public.gc_owner_control('overview')$q$,'42501','no overview for a second super admin');
select fixture.denied($q$select public.gc_owner_control('suspend',fixture.id(1),now(),'Reason')$q$,'42501','no peer suspension');
select fixture.denied('select * from private.gc_organization_owner','42501','no private appointment roster');
select fixture.denied('select * from private.gc_access_history','42501','no private audit export');
select fixture.denied('select private.gc_owner_state()','42501','internal function grant closed');
select fixture.login(1,'aal1');
select fixture.check_ok(public.gc_owner_control()->>'state'='verify','password-only session cannot accept');
select fixture.denied($q$select public.gc_owner_control('accept')$q$,'gc_verify_again','second factor required');
select fixture.login(1,'aal2',0,jsonb_build_object('session_id',fixture.id(12)));
select fixture.check_ok(public.gc_owner_control()->>'state'='standard','wrong session binding');
select fixture.login(1,'aal2',0,'{"is_anonymous":true}');
select fixture.check_ok(public.gc_owner_control()->>'state'='standard','anonymous claim rejected');
select fixture.login(1,'aal2',0,'{"client_id":"test"}');
select fixture.check_ok(public.gc_owner_control()->>'state'='standard','OAuth client rejected');
select fixture.login(1,'aal2',-2,'{"amr":[]}');
select fixture.check_ok(public.gc_owner_control()->>'state'='verify','missing TOTP proof');
select fixture.login(1,'aal2',5);
select fixture.check_ok(public.gc_owner_control()->>'state'='verify','proof predating appointment');
select fixture.login(1,'aal2',-60);
select fixture.check_ok(public.gc_owner_control()->>'state'='verify','future proof refused');
select fixture.login(1);
reset role;
savepoint changed_email;
update auth.users set email='other@example.test' where id=fixture.id(1);
select fixture.check_ok(public.gc_owner_control()->>'state'='standard','divergent login address blocks review');
rollback to changed_email;
update auth.sessions set aal='aal1' where user_id=fixture.id(1);
select fixture.check_ok(public.gc_owner_control()->>'state'='verify','database session must still be aal2');
update auth.sessions set aal='aal2',not_after=now() where user_id=fixture.id(1);
select fixture.check_ok(public.gc_owner_control()->>'state'='standard','expired session rejected');
update auth.sessions set not_after=null,oauth_client_id=fixture.id(9) where user_id=fixture.id(1);
select fixture.check_ok(public.gc_owner_control()->>'state'='standard','OAuth session rejected');
update auth.sessions set oauth_client_id=null, factor_id=fixture.id(29) where user_id=fixture.id(1);
insert into auth.mfa_factors values(fixture.id(29),fixture.id(1),'verified','totp');
select fixture.check_ok(public.gc_owner_control()->>'state'='verify','a new unapproved factor cannot claim an appointment');
update auth.sessions set factor_id=fixture.id(21) where user_id=fixture.id(1);
update auth.users set banned_until=now()+interval '1 hour' where id=fixture.id(1);
select fixture.check_ok(public.gc_owner_control()->>'state'='standard','banned account');
update auth.users set banned_until=null where id=fixture.id(1);
savepoint expired_invite;
update private.gc_organization_owner set appointed_at=now()-interval '25 hours';
select fixture.check_ok(public.gc_owner_control()->>'state'='recovery','appointment expires after 24 hours if not accepted');
rollback to expired_invite;
set local role authenticated;
select fixture.login(1);
select fixture.check_ok(public.gc_owner_control()->>'state'='accept','verified nominee may accept');
select fixture.denied($q$select public.gc_owner_control('overview')$q$,'42501','explicit acceptance required');
select fixture.check_ok(public.gc_owner_control('accept')->>'state'='active','MFA-bound acceptance');
select fixture.denied($q$select public.gc_owner_control('accept')$q$,'gc_invalid_target','no duplicate acceptance');
select fixture.check_ok(jsonb_array_length(public.gc_owner_control('overview')->'team')=5
    and (public.gc_owner_control('overview')->>'remaining_seconds')::int between 1 and 930,'review has only other privileged staff and a finite lease');
select fixture.check_ok(not (public.gc_owner_control('overview')::text ~ 'email|factor_id|example.test|session_id'),'no credential fields in overview');
select fixture.denied($q$select public.gc_owner_control('suspend',fixture.id(1),now(),'Reason')$q$,'gc_invalid_target','no self-suspension');
select fixture.denied($q$select public.gc_owner_control('promote',fixture.id(4),now(),'Reason')$q$,'gc_ineligible_account','promotion needs MFA');
select fixture.denied($q$select public.gc_owner_control('promote',fixture.id(5),now(),'Reason')$q$,'gc_ineligible_account','branch-only account ineligible');
select fixture.denied($q$select public.gc_owner_control('promote',fixture.id(6),now(),'Reason')$q$,'gc_ineligible_account','no jump from warehouse to super');
select fixture.denied($q$select public.gc_owner_control('promote',fixture.id(3),now(),' ')$q$,'gc_reason_required','no empty reason');
select fixture.denied($q$select public.gc_owner_control('promote',fixture.id(3),now(),repeat('a',241))$q$,'gc_reason_required','reason length limit');
select fixture.denied($q$select public.gc_owner_control('promote',fixture.id(3),null,'Reason')$q$,'gc_access_changed','current row version required');
select fixture.denied($q$update public.staff set role='admin' where id=fixture.id(2)$q$,'42501','owner also has no direct writes');
select fixture.check_ok(public.gc_owner_control('promote',fixture.id(3),now(),'Approved by board')->>'event'='promote','promotion');
select fixture.denied($q$select public.gc_owner_control('demote',fixture.id(3),now(),'Another')$q$,'gc_access_changed','stale edit refused');
select fixture.check_ok(public.gc_owner_control('suspend',id,updated_at,'Review pause')->>'event'='suspend','suspension')
  from public.staff where id=fixture.id(3);
select fixture.check_ok(not active and not is_active,'both flags suspended') from public.staff where id=fixture.id(3);
select fixture.check_ok(public.gc_owner_control('resume',id,updated_at,'Issue resolved')->>'event'='resume','resumption')
  from public.staff where id=fixture.id(3);
select fixture.check_ok(public.gc_owner_control('demote',id,updated_at,'End of term')->>'event'='demote','demotion')
  from public.staff where id=fixture.id(3);
select fixture.check_ok(active and is_active and role='admin','access flags remain consistent') from public.staff where id=fixture.id(3);
select fixture.check_ok(count(*)=4 and bool_and(staff_id=fixture.id(1) and target_id=fixture.id(3)::text
    and details not like '%Approved by board%' and details::jsonb ? 'review_id'),'every operation attributed without confidential reasons')
  from public.staff_activity_log where action like 'staff_access.%';
select fixture.denied('delete from private.gc_access_history','42501','owner cannot erase history');
select fixture.denied($q$select private.gc_withdraw_owner(fixture.id(1),'Remove')$q$,'42501','project-level recovery only');
reset role;
select fixture.check_ok(count(*)=6 and count(*) filter(where event='promote' and reason='Approved by board'
    and before_access->>'role'='admin' and after_access->>'role'='super_admin')=1,
    'appointment, acceptance and all changes are recorded') from private.gc_access_history;
alter table public.staff_activity_log add constraint fixture_audit_fail check (target_id<>fixture.id(2)::text);
set local role authenticated;
select fixture.denied($q$select public.gc_owner_control('suspend',fixture.id(2),now(),'Abort case')$q$,'23514','failure to append activity aborts the change');
reset role;
select fixture.check_ok((select is_active from public.staff where id=fixture.id(2))
  and (select count(*)=6 from private.gc_access_history),'audit and staff change rolled back atomically');

select fixture.check_ok(not exists(select 1 from existing_access a join pg_class c on c.oid=a.oid where a.relacl is distinct from c.relacl)
  and not exists(select 1 from pg_trigger where not tgisinternal and tgrelid in ('public.staff'::regclass,'public.customer_directory'::regclass)),
  'no grants or triggers changed on existing tables');
savepoint old_operation;
revoke execute on function public.super_admin_set_staff_status(uuid,boolean) from authenticated;
set local role authenticated;
select fixture.denied($q$select public.gc_owner_control('suspend',fixture.id(2),now(),'Rejected test')$q$,'42501','cannot use a retired operation');
rollback to old_operation;

-- An active appointment never satisfies a future check by itself.
update private.gc_organization_owner set appointed_at=now()-interval '2 hours';
select fixture.login(1,'aal2',901);
select fixture.check_ok(public.gc_owner_control()->>'state'='verify','15 minute limit on a valid session');
select fixture.denied($q$select public.gc_owner_control('overview')$q$,'gc_verify_again','stale second factor cannot read privileged data');
select fixture.denied($q$select public.gc_owner_control('suspend',fixture.id(2),now(),'Pause')$q$,'gc_verify_again','stale second factor cannot write');
select fixture.login(1);
update auth.sessions set factor_id=fixture.id(29) where user_id=fixture.id(1);
select fixture.check_ok(public.gc_owner_control()->>'state'='verify','session must use the accepted factor');
update auth.sessions set factor_id=fixture.id(21) where user_id=fixture.id(1);
update auth.mfa_factors set status='unverified' where id=fixture.id(21);
select fixture.check_ok(public.gc_owner_control()->>'state'='recovery','unlinked approved factor requires operator recovery');
select fixture.denied($q$select public.gc_owner_control('overview')$q$,'42501','no substitution by new factor');
update auth.mfa_factors set status='verified' where id=fixture.id(21);
select fixture.denied($q$select private.gc_withdraw_owner(fixture.id(2),'Wrong ID')$q$,'gc_appointment_changed','stale withdrawal refused');
select private.gc_withdraw_owner(fixture.id(1),'Approved recovery test');
select fixture.check_ok(public.gc_owner_control()->>'state'='standard','withdrawal is effective without waiting for JWT expiry');
select fixture.denied($q$select public.gc_owner_control('overview')$q$,'42501','an old session cannot regain access');
select fixture.check_ok((select count(*)=7 from private.gc_access_history) and
  (select role='super_admin' and active and is_active from public.staff where id=fixture.id(1)),
  'withdrawal keeps original role and audit history intact');
rollback;
