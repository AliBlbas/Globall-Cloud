-- Staff edits go through account-admin, which checks the caller, the target
-- and the requested role. Keep staff reads and the existing owner RPCs.
-- The older write policies checked only whether the caller was an admin.
set local lock_timeout = '5s';

revoke insert, update, delete on table public.staff from authenticated;
drop policy if exists staff_access_insert_admin on public.staff;
drop policy if exists staff_access_update_admin on public.staff;
drop policy if exists staff_access_delete_admin on public.staff;

do $$
begin
  if exists (
    select 1 from (values ('anon'), ('authenticated')) as client(role_name)
    where has_any_column_privilege(client.role_name, 'public.staff', 'INSERT')
       or has_any_column_privilege(client.role_name, 'public.staff', 'UPDATE')
       or has_table_privilege(client.role_name, 'public.staff', 'DELETE')
  ) or not has_table_privilege('authenticated', 'public.staff', 'SELECT')
    or not has_table_privilege('service_role', 'public.staff', 'SELECT')
    or not has_table_privilege('service_role', 'public.staff', 'INSERT')
    or not has_table_privilege('service_role', 'public.staff', 'UPDATE')
  then
    raise exception 'Unexpected staff privileges. Review grants before applying this migration.';
  end if;
end $$;
