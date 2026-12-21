update public.staff set role='super_admin' where id=fixture.id(2);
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
\ir ../../supabase/migrations/20261219010339_owner_access_review.sql
