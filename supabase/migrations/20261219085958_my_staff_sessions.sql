-- A staff member can inspect their own first-party sessions. Do not return
-- identifiers, network addresses, raw headers, user emails or credentials.
-- No arguments may select a different account. Authentication remains in Auth.
create function private.gc_self_staff_id()
returns uuid language plpgsql stable security invoker set search_path = ''
as $$
declare
  claims jsonb := auth.jwt();
  actor uuid := auth.uid();
  sid uuid := nullif(claims->>'session_id','')::uuid;
begin
  if actor is null or sid is null or (claims->>'role') is distinct from 'authenticated'
     or (claims->>'is_anonymous') is distinct from 'false' or claims->>'client_id' is not null
     or not exists (
       select 1 from public.staff s
       join auth.users u on u.id = s.id
       join auth.sessions a on a.user_id = s.id
       where s.id=actor and a.id=sid and a.oauth_client_id is null
         and (a.not_after is null or a.not_after > statement_timestamp())
         and s.active and s.is_active and s.role in ('super_admin','admin','accountant','finance',
           'warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','delivery','driver')
         and u.deleted_at is null and not u.is_anonymous and u.email_confirmed_at is not null
         and (u.banned_until is null or u.banned_until <= statement_timestamp())
         and lower(s.email)=lower(u.email)
         and not exists(select 1 from public.customer_directory d where d.auth_user_id=actor)
         and (
           not exists (select 1 from auth.mfa_factors f where f.user_id=actor and f.status='verified')
           or (claims->>'aal'='aal2' and a.aal::text='aal2' and exists (
             select 1 from auth.mfa_factors f where f.user_id=actor and f.id=a.factor_id and f.status='verified'
           ))
         )
     ) then raise exception 'gc_forbidden' using errcode='42501'; end if;
  return actor;
end $$;
revoke all on function private.gc_self_staff_id() from public, anon, authenticated, service_role;

-- Auth owns the session table. The only definer routine is private and
-- rechecks the caller's signed session before selecting a bounded list.
create function private.gc_my_staff_sessions()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := private.gc_self_staff_id();
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  result jsonb;
begin
  if actor is null or actor is distinct from auth.uid() then raise exception 'gc_forbidden' using errcode='42501'; end if;
  with mine as (
    select id=sid as current_session,
      created_at as signed_in, coalesce(refreshed_at,updated_at,created_at) as refreshed,
      case when user_agent ilike '%iphone%' then 'iphone'
           when user_agent ilike '%ipad%' then 'ipad'
           when user_agent ilike '%android%' then 'android'
           when user_agent ilike '%windows%' then 'windows'
           when user_agent ilike '%macintosh%' then 'mac'
           when user_agent ilike '%linux%' then 'linux' else 'other' end as device,
      case when user_agent ~* '(edg|edgios|edga)/' then 'edge'
           when user_agent ~* '(firefox|fxios)/' then 'firefox'
           when user_agent ~* '(chrome|crios)/' then 'chrome'
           when user_agent ilike '%safari/%' then 'safari' else 'other' end as browser
    from auth.sessions where user_id=actor and oauth_client_id is null
      and (not_after is null or not_after > statement_timestamp())
  ), recent as (
    select * from mine order by current_session desc,refreshed desc nulls last limit 20
  )
  select jsonb_build_object('total',(select count(*) from mine),
    'checked_at', statement_timestamp(),
    'sessions',coalesce(jsonb_agg(to_jsonb(r) order by current_session desc, refreshed desc nulls last),'[]'::jsonb))
    into result from recent r;
  return result;
end $$;

create function public.gc_my_staff_sessions()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.gc_my_staff_sessions() $$;
revoke all on function private.gc_my_staff_sessions() from public,anon,authenticated,service_role;
revoke all on function public.gc_my_staff_sessions() from public,anon,authenticated,service_role;
grant execute on function private.gc_my_staff_sessions() to authenticated;
grant execute on function public.gc_my_staff_sessions() to authenticated;
