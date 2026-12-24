-- Preserve existing GC allocation and validation; add only numeric independent GCN.
create or replace function public.assign_customer_gc_identity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_code text;
begin
  if nullif(trim(new.code), '') is null and nullif(trim(new.gc_code), '') is null then
    requested_code := 'GC-' || nextval('public.customer_gc_number_seq')::text;
  elsif nullif(trim(new.code), '') is not null then
    requested_code := upper(trim(new.code));
  else
    requested_code := upper(trim(new.gc_code));
  end if;

  if requested_code !~ '^GC-[A-Z0-9-]{2,30}$' and requested_code !~ '^GCN-[0-9]{1,12}$' then
    raise exception 'Customer code must match GC-* format';
  end if;

  if new.code is not null and new.gc_code is not null and upper(trim(new.code)) <> upper(trim(new.gc_code)) then
    raise exception 'Customer code and GC code must match';
  end if;

  new.code := requested_code;
  new.gc_code := requested_code;
  return new;
end;
$$;

-- Production also has a legacy identity trigger not present in every historical
-- bootstrap. Preserve its exact implementation/privileges, widening ONLY its
-- two known format checks. Abort on unexpected drift rather than replacing it
-- with a guessed body. Fresh schemas without this legacy trigger need no patch.
DO $legacy$
DECLARE
  v_oid regprocedure := to_regprocedure('public.set_customer_gc_code()');
  v_definition text;
  v_old text := quote_literal('^GC-[A-Z0-9-]{2,30}$');
  v_new text := quote_literal('^(GC-[A-Z0-9-]{2,30}|GCN-[0-9]{1,12})$');
BEGIN
  IF v_oid IS NOT NULL THEN
    v_definition := pg_get_functiondef(v_oid);
    IF (length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old) <> 2 THEN
      RAISE EXCEPTION 'Legacy customer identity contract drifted; review before GCN release';
    END IF;
    EXECUTE replace(v_definition,v_old,v_new);
  ELSIF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.customer_directory'::regclass AND tgname='trg_customer_gc_code' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'Unexpected legacy identity trigger';
  END IF;
END;
$legacy$;

-- Keep the production GC check's existing numeric allowance, and add GCN.
ALTER TABLE public.customer_directory DROP CONSTRAINT IF EXISTS customer_directory_gc_format_chk;
ALTER TABLE public.customer_directory ADD CONSTRAINT customer_directory_gc_format_chk
CHECK (normalized_gc_code IS NULL OR normalized_gc_code ~ '^GC-[0-9]+$' OR normalized_gc_code ~ '^GCN-[0-9]{1,12}$');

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
      AND normalized_gc_code IS NOT DISTINCT FROM code AND is_active IS FALSE AND auth_user_id IS NULL AND customer_status IS NOT DISTINCT FROM 'inactive')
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
