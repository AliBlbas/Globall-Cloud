-- An organization can appoint exactly one of its existing, verified, all-branch
-- super admins. No new login, JWT role, client secret, or first-visitor claim.
-- The staff directory continues to report the actual operational role. This
-- additional governance appointment and its audit trail stay off the Data API.
-- Additive feature only. Leaves all existing staff roles, permissions,
-- tables, triggers, and grants unchanged. A review can only call one of the
-- existing Super Admin operations, after a fresh verification and explicit
-- confirmation. No user is appointed or modified by this migration.

create table private.gc_organization_owner (
  singleton boolean primary key default true check (singleton),
  staff_id uuid not null unique,
  appointed_at timestamptz not null default clock_timestamp(),
  approved_factors uuid[] not null check (cardinality(approved_factors) > 0),
  accepted_at timestamptz,
  accepted_factor_id uuid,
  check (accepted_factor_id is null or accepted_factor_id = any(approved_factors)),
  check ((accepted_at is null) = (accepted_factor_id is null)),
  check (accepted_at is null or accepted_at >= appointed_at)
);
create table private.gc_access_history (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id uuid,
  operator_role name not null default session_user,
  subject_id uuid not null,
  event text not null check (event in ('appointed','accepted','promote','demote','suspend','resume','withdrawn')),
  before_access jsonb,
  after_access jsonb,
  reason text not null check (char_length(reason) between 5 and 240)
);
create index gc_access_history_recent on private.gc_access_history (occurred_at desc, id desc);
alter table private.gc_organization_owner enable row level security;
alter table private.gc_access_history enable row level security;
create policy gc_owner_operator_only on private.gc_organization_owner as restrictive
  for all to public using (false) with check (false);
create policy gc_history_operator_only on private.gc_access_history as restrictive
  for all to public using (false) with check (false);
revoke all on private.gc_organization_owner, private.gc_access_history from public,anon,authenticated,service_role;
revoke all on sequence private.gc_access_history_id_seq from public,anon,authenticated,service_role;

-- Appointment is an operator action outside the app. The login is a second
-- cross-check against a known account ID. A lookup by email never confers rights.
create function private.gc_appoint_owner(p_staff_id uuid, p_login text, p_reason text)
returns void language plpgsql security invoker set search_path = ''
as $$
declare factors uuid[];
begin
  if nullif(btrim(p_login),'') is null or p_reason~'[[:cntrl:]]' or coalesce(char_length(btrim(p_reason)),0) not between 5 and 240
    then raise exception 'gc_invalid_appointment'; end if;
  perform 1 from public.staff s join auth.users u on u.id=s.id
    where s.id=p_staff_id and s.role='super_admin' and s.branch='all'
      and s.is_active and s.active and u.email_confirmed_at is not null
      and u.deleted_at is null and not u.is_anonymous
      and (u.banned_until is null or u.banned_until <= now())
      and lower(s.email)=lower(btrim(p_login)) and lower(u.email)=lower(btrim(p_login))
      and not exists(select 1 from public.customer_directory d where d.auth_user_id=s.id)
    for update of s;
  if not found then raise exception 'gc_ineligible_account'; end if;
  -- A password alone must never be enough to set up the owner's second
  -- factor after nomination. Pin the already-verified factor IDs, not secrets.
  select array_agg(id order by id) into factors from auth.mfa_factors
    where user_id=p_staff_id and factor_type='totp' and status='verified';
  if factors is null then raise exception 'gc_existing_mfa_required'; end if;
  insert into private.gc_organization_owner(staff_id,approved_factors) values (p_staff_id,factors);
  insert into private.gc_access_history(event,subject_id,reason)
    values ('appointed',p_staff_id,btrim(p_reason));
end $$;
revoke all on function private.gc_appoint_owner(uuid,text,text) from public,anon,authenticated,service_role;

-- For verified project-level recovery only. A stale ID never clears a newer appointment.
create function private.gc_withdraw_owner(p_staff_id uuid, p_reason text)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if p_reason~'[[:cntrl:]]' or coalesce(char_length(btrim(p_reason)),0) not between 5 and 240
    then raise exception 'gc_reason_required'; end if;
  delete from private.gc_organization_owner where staff_id=p_staff_id;
  if not found then raise exception 'gc_appointment_changed'; end if;
  insert into private.gc_access_history(event,subject_id,reason)
    values ('withdrawn',p_staff_id,btrim(p_reason));
end $$;
revoke all on function private.gc_withdraw_owner(uuid,text) from public,anon,authenticated,service_role;

-- Never accept a caller-supplied actor, role or assurance level. Check the signed
-- session against current Auth and staff records on every privileged request.
-- This is called only inside the two trusted routines below.
create function private.gc_owner_state()
returns text language plpgsql stable security invoker set search_path = ''
as $$
declare
  me uuid := auth.uid();
  claims jsonb := auth.jwt();
  appointment private.gc_organization_owner%rowtype;
  session_row record;
  proof_at timestamptz;
begin
  if me is null or (claims->>'role') is distinct from 'authenticated'
    or coalesce((claims->>'is_anonymous')::boolean,true)
    or claims->>'client_id' is not null then return 'standard'; end if;
  select * into appointment from private.gc_organization_owner where staff_id=me;
  if not found then return 'standard'; end if;
  select a.aal::text as level, a.factor_id as factor into session_row
    from auth.sessions a join auth.users u on a.user_id=u.id
    join public.staff s on s.id=u.id
    where a.user_id=me and a.id=nullif(claims->>'session_id','')::uuid
      and a.oauth_client_id is null and (a.not_after is null or a.not_after>statement_timestamp())
      and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and s.role='super_admin' and s.is_active and s.active and s.branch='all'
      and lower(u.email)=lower(s.email)
      and not exists(select 1 from public.customer_directory d where d.auth_user_id=me);
  if not found then return 'standard'; end if;
  if appointment.accepted_at is null and appointment.appointed_at < statement_timestamp()-interval '24 hours'
    then return 'recovery'; end if;
  if not exists(
    select 1 from auth.mfa_factors f where f.user_id=me and f.id=any(appointment.approved_factors)
      and (appointment.accepted_at is null or f.id=appointment.accepted_factor_id)
      and f.status='verified' and f.factor_type='totp'
  ) then return 'recovery'; end if;
  if session_row.factor is null or not (session_row.factor=any(appointment.approved_factors))
    or (appointment.accepted_at is not null and appointment.accepted_factor_id is distinct from session_row.factor)
    or claims->>'aal' is distinct from 'aal2' or session_row.level is distinct from 'aal2'
    or not exists (select 1 from auth.mfa_factors f where f.user_id=me and f.id=session_row.factor
      and f.status='verified' and f.factor_type='totp')
    then return 'verify'; end if;
  select max(to_timestamp((entry->>'timestamp')::double precision)) into proof_at
    from jsonb_array_elements(claims->'amr') as entry
    where entry->>'method'='totp' and entry->>'timestamp' ~ '^[0-9]{1,11}$';
  if proof_at is null or proof_at <= date_trunc('second',appointment.appointed_at)
    or proof_at <= statement_timestamp()-interval '15 minutes' or proof_at > statement_timestamp()+interval '30 seconds'
    then return 'verify'; end if;
  if appointment.accepted_at is null then return 'accept'; end if;
  return 'active';
end $$;
revoke all on function private.gc_owner_state() from public,anon,authenticated,service_role;

-- The authenticated wrapper has no actor argument. Only the caller can see
-- their own appointment state, and only the verified owner can open the review.
create function private.gc_owner_control(
  p_command text, p_target uuid, p_expected timestamptz, p_reason text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  level text;
  person public.staff%rowtype;
  actor_name text;
  saved public.staff%rowtype;
  old_state jsonb;
  new_state jsonb;
  audit_id bigint;
  team jsonb;
  history jsonb;
  reason text := btrim(p_reason);
begin
  if p_command is null or p_command not in ('status','overview','accept','promote','demote','suspend','resume')
    then raise exception 'gc_invalid_request'; end if;
  if p_command='status' then
    level := private.gc_owner_state();
    return jsonb_build_object('state',level);
  end if;
  if me is null or not private.is_super_admin() then raise exception 'gc_forbidden' using errcode='42501'; end if;

  -- Serialize transfers, changing access and accepting an appointment.
  if p_command<>'overview' then
    perform 1 from private.gc_organization_owner where staff_id=me for update;
    if not found then raise exception 'gc_forbidden' using errcode='42501'; end if;
  end if;
  level := private.gc_owner_state();
  if level='verify' then raise exception 'gc_verify_again' using errcode='42501'; end if;
  if p_command='accept' and level='accept' then
    update private.gc_organization_owner o set accepted_at=clock_timestamp(),accepted_factor_id=a.factor_id
      from auth.sessions a where o.staff_id=me and o.accepted_at is null
        and a.factor_id=any(o.approved_factors) and a.aal::text='aal2' and a.oauth_client_id is null
        and (a.not_after is null or a.not_after>statement_timestamp()) and a.id=(auth.jwt()->>'session_id')::uuid and a.user_id=me and a.factor_id is not null;
    if not found then raise exception 'gc_appointment_changed'; end if;
    insert into private.gc_access_history(actor_id,subject_id,event,reason)
      values(me,me,'accepted','Verified with a current second factor.');
    return jsonb_build_object('state','active');
  end if;
  if level<>'active' then raise exception 'gc_forbidden' using errcode='42501'; end if;

  if p_command='overview' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',s.id,'name',s.full_name,'role',s.role,'branch',s.branch,
      'active',s.is_active and coalesce(s.active,true),'updated_at',s.updated_at,
      'eligible',s.is_active and s.active is true and s.role='admin'
        and s.branch='all' and u.email_confirmed_at is not null and not u.is_anonymous
        and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
        and lower(u.email)=lower(s.email)
        and not exists(select 1 from public.customer_directory d where d.auth_user_id=s.id)
        and exists(select 1 from auth.mfa_factors f where f.user_id=s.id and f.status='verified' and f.factor_type='totp')
    ) order by s.role desc,s.full_name,s.id),'[]'::jsonb) into team
    from public.staff s join auth.users u on u.id=s.id
    where s.role in ('admin','super_admin') and s.id<>me;
    select coalesce(jsonb_agg(jsonb_build_object(
      'event',e.event,'at',e.occurred_at,'subject',coalesce(s.full_name,e.subject_id::text),
      'actor',case when e.actor_id is null then null else coalesce(a.full_name,e.actor_id::text) end,
      'reason',e.reason,'before',e.before_access,'after',e.after_access
    ) order by e.occurred_at desc,e.id desc),'[]'::jsonb) into history
    from (select * from private.gc_access_history order by occurred_at desc,id desc limit 50) e
      left join public.staff s on s.id=e.subject_id left join public.staff a on a.id=e.actor_id;
    return jsonb_build_object('state','active','team',team,'history',history,
      'remaining_seconds', (select floor(max((entry->>'timestamp')::double precision)
        + 900 - extract(epoch from statement_timestamp()))
        from jsonb_array_elements(auth.jwt()->'amr') as entry
        where entry->>'method'='totp' and entry->>'timestamp' ~ '^[0-9]{1,11}$'));
  end if;

  if p_command not in ('promote','demote','suspend','resume') or p_target is null or p_target=me
    then raise exception 'gc_invalid_target'; end if;
  if coalesce(char_length(reason),0) not between 5 and 240 or reason~'[[:cntrl:]]'
    then raise exception 'gc_reason_required'; end if;
  select * into person from public.staff where id=p_target for update;
  if not found or p_expected is distinct from person.updated_at then raise exception 'gc_access_changed'; end if;
  old_state := jsonb_build_object('role',person.role,'branch',person.branch,
    'active',person.is_active and coalesce(person.active,true));
  if p_command='promote' then
    if person.role is distinct from 'admin' or person.branch is distinct from 'all'
       or exists(select 1 from public.customer_directory d where d.auth_user_id=person.id)
       or not person.is_active or person.active is not true or not exists(
         select 1 from auth.users u join auth.mfa_factors f on f.user_id=u.id
         where u.id=p_target and lower(u.email)=lower(person.email) and u.email_confirmed_at is not null
           and u.deleted_at is null and not u.is_anonymous and (u.banned_until is null or u.banned_until<=now())
           and f.status='verified' and f.factor_type='totp'
       ) then raise exception 'gc_ineligible_account'; end if;
    person.role := 'super_admin';
  else
    if person.role is distinct from 'super_admin' then raise exception 'gc_invalid_target'; end if;
    if p_command='demote' then
      person.role := 'admin';
    elsif p_command='suspend' and person.is_active then
      person.is_active := false; person.active := false;
    elsif p_command='resume' and not person.is_active then
      person.is_active := true; person.active := true;
    else raise exception 'gc_access_changed';
    end if;
  end if;
  new_state := jsonb_build_object('role',person.role,'branch',person.branch,
    'active',person.is_active and coalesce(person.active,true));
  -- Require the underlying, existing authority as well. If these operations
  -- are retired, a review can no longer apply that kind of change.
  if p_command in ('promote','demote') then
    if not has_function_privilege('authenticated','public.super_admin_set_staff_role(uuid,text,text)','EXECUTE')
      then raise exception 'gc_forbidden' using errcode='42501'; end if;
    perform public.super_admin_set_staff_role(p_target,person.role,null);
  else
    if not has_function_privilege('authenticated','public.super_admin_set_staff_status(uuid,boolean)','EXECUTE')
      then raise exception 'gc_forbidden' using errcode='42501'; end if;
    perform public.super_admin_set_staff_status(p_target,person.is_active);
  end if;
  select * into saved from public.staff where id=p_target;
  if not found or (saved.role,saved.branch,saved.is_active,saved.active) is distinct from
    (person.role,person.branch,person.is_active,person.active) then raise exception 'gc_access_changed'; end if;
  insert into private.gc_access_history(actor_id,subject_id,event,before_access,after_access,reason)
    values(me,p_target,p_command,old_state,new_state,reason) returning id into audit_id;
  -- Ordinary activity remains attributable to the real actor. The confidential
  -- reason stays in the dedicated history rather than in the team feed.
  select full_name into actor_name from public.staff where id=me;
  insert into public.staff_activity_log(staff_id,staff_name,action,target_id,details)
    values(me,actor_name,'staff_access.'||p_command,p_target::text,
      jsonb_build_object('before',old_state,'after',new_state,'review_id',audit_id)::text);
  return jsonb_build_object('state','active','event',p_command,'review_id',audit_id);
end $$;

create function public.gc_owner_control(
  p_command text default 'status', p_target uuid default null,
  p_expected timestamptz default null, p_reason text default null
) returns jsonb language sql security invoker set search_path = ''
as $$ select private.gc_owner_control(p_command,p_target,p_expected,p_reason) $$;

revoke all on function private.gc_owner_control(text,uuid,timestamptz,text) from public,anon,authenticated,service_role;
revoke all on function public.gc_owner_control(text,uuid,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function private.gc_owner_control(text,uuid,timestamptz,text) to authenticated;
grant execute on function public.gc_owner_control(text,uuid,timestamptz,text) to authenticated;
comment on function public.gc_owner_control(text,uuid,timestamptz,text) is
  'Organization governance. The verified and appointed owner may review and change Super Admin access. Every change is attributed and audited.';
