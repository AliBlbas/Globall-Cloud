CREATE OR REPLACE FUNCTION public.normalize_customer_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_code text;
BEGIN
  v_code := upper(trim(coalesce(NEW.gc_code, NEW.code, '')));
  IF v_code = '' THEN
    RAISE EXCEPTION 'GC customer code is required';
  END IF;
  IF v_code !~ '^GC-[0-9]+$' AND v_code !~ '^GCN-[0-9]{1,12}$' THEN
    RAISE EXCEPTION 'Customer code must match GC-<number>';
  END IF;

  IF v_code ~ '^GCN-' AND (NEW.code IS DISTINCT FROM v_code OR NEW.is_active IS DISTINCT FROM false OR NEW.auth_user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'China customer must be registered inactive with an exact independent GCN code';
  END IF;
  NEW.gc_code := v_code;
  NEW.normalized_gc_code := v_code;
  NEW.purchase_first_name := replace(v_code, 'GC-', 'Gc-');
  NEW.purchase_last_name := nullif(trim(NEW.name), '');
  NEW.whatsapp_group_name := replace(v_code, 'GC-', 'Gc-');
  RETURN NEW;
END;
$function$
;

-- Stage China customers in the existing directory, without active login.
-- No existing directory row is updated. Activation requires a separate reviewed migration.
ALTER TABLE public.customer_directory ADD CONSTRAINT customer_directory_gcn_inactive_stage
CHECK (
  NOT (coalesce(code,'') ~* '^GCN-' OR coalesce(gc_code,'') ~* '^GCN-' OR coalesce(normalized_gc_code,'') ~* '^GCN-')
  OR (coalesce(code,'') ~ '^GCN-[0-9]{1,12}$' AND gc_code IS NOT DISTINCT FROM code
      AND normalized_gc_code IS NOT DISTINCT FROM code AND is_active IS FALSE AND auth_user_id IS NULL)
);

-- A direct authenticated/anonymous client must not reserve a China identity.
CREATE FUNCTION public.guard_staged_china_customer() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $guard$
BEGIN
  IF coalesce(NEW.code,'') ~* '^GCN-' OR coalesce(NEW.gc_code,'') ~* '^GCN-' OR coalesce(NEW.normalized_gc_code,'') ~* '^GCN-' THEN
    IF current_user NOT IN ('service_role','postgres') THEN
      RAISE EXCEPTION 'China identities require privileged registration';
    END IF;
  END IF;
  RETURN NEW;
END;
$guard$;
CREATE TRIGGER trg_guard_staged_china_customer BEFORE INSERT OR UPDATE ON public.customer_directory
FOR EACH ROW EXECUTE FUNCTION public.guard_staged_china_customer();
REVOKE ALL ON FUNCTION public.guard_staged_china_customer() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_staged_china_customer() TO service_role;

-- Invite URLs are bearer invitations, not public directory fields.
create table public.customer_whatsapp_group_links (
  customer_id uuid primary key references public.customer_directory(id) on delete cascade,
  gc_code text not null check (gc_code ~ '^GCN?-[0-9]{1,12}$'),
  invite_url text not null unique check (invite_url ~ '^https://chat[.]whatsapp[.]com/[A-Za-z0-9]{16,64}$'),
  updated_at timestamptz not null default now()
);
alter table public.customer_whatsapp_group_links enable row level security;
revoke all on public.customer_whatsapp_group_links from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.customer_whatsapp_group_links to service_role;
