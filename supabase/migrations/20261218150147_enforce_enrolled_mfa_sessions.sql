-- Existing restrictive row and storage policies already call this private
-- helper as an initplan. Preserve the signed-in / non-anonymous checks.
-- User metadata and cached JWT factor lists cannot override a verified factor.
create or replace function private.is_real_authenticated_session()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select (select auth.uid()) is not null
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false) is false
    and (
      coalesce((select auth.jwt()->>'aal'), '') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id=(select auth.uid()) and f.status='verified'
      )
    );
$$;

revoke all on function private.is_real_authenticated_session() from public, anon;
grant execute on function private.is_real_authenticated_session() to authenticated;
