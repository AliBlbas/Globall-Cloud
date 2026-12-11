# Supabase production hardening — 2026-12-11

Project: `Globall Cloud` (`ahslifnthiwfkmaswjno`)  
Database: PostgreSQL 17  
Source branch: `Product`

## Applied to Production

### 1. Real-session restrictive guard
Migration: `20261211004017_20261211_restrict_authenticated_anonymous_sessions.sql`

- Added a restrictive `gc_block_anonymous` policy to each public base table that had an `authenticated` or `PUBLIC` policy but did not already have the guard.
- Added a restrictive anonymous-session guard to `storage.objects`.
- Left existing permissive owner, staff, branch, finance, and public-read policies intact.
- Tightened `search_path` to `pg_catalog` for the private session/role helper functions and the invoice-print function.

Verification:
- 91/91 public base tables with authenticated or PUBLIC policies now have the named guard.
- A JWT test returned `false` for `is_anonymous=true` and `true` for a normal authenticated JWT.
- Storage has the restrictive guard policy.
- Production project remained `ACTIVE_HEALTHY`.

### 2. Invoice-print RPC hardening
Migration: `20261211004134_20261211_isolate_shipment_invoice_print_definer.sql`

- Moved the original `SECURITY DEFINER` implementation to the non-exposed `private` schema.
- Kept `public.set_shipment_invoice_print_details` as a `SECURITY INVOKER` wrapper with the same RPC name, arguments, defaults, and return type.
- Revoked `EXECUTE` from `PUBLIC` and `anon`; kept it for `authenticated` and `service_role`.
- The private implementation still checks for an active staff account with role `admin`, `super_admin`, or `accountant`.

Verification:
- Public wrapper is not SECURITY DEFINER.
- Anonymous role cannot execute the public wrapper.
- Authenticated role can execute the public wrapper.
- Supabase no longer reports the authenticated SECURITY DEFINER finding for this function.

## Log review (last 24 hours)

- Edge API: 3,060 HTTP 200, 2 HTTP 201, 2 HTTP 204, 90 HTTP 401; no 5xx responses appeared in the returned edge-log status groups.
- The 90 HTTP 401 responses were unauthenticated GETs against 18 protected staff/finance/warehouse tables, with requests using a Node user-agent from two hosting networks. They were rejected; this is not evidence of successful access.
- PostgreSQL showed 90 permission-denied (`42501`) entries for the same protected-table reads.
- Storage log status group contained HTTP 200 responses only.
- Several other isolated SQL errors were reviewed; the visible examples were dashboard/test queries and an MCP query against a non-existent database `logs` relation, not customer transaction failures.

## Remaining owner actions (Dashboard / Storage)

These require the Supabase Dashboard or an authenticated Storage API session and were not changed by SQL:

1. Authentication: disable anonymous sign-ins (the application source has no `signInAnonymously` call; production currently had zero anonymous Auth users).
2. Authentication: enable leaked-password protection, where supported by the project's plan.
3. Authentication: set email OTP expiry to 3,600 seconds or less.
4. Authentication: remove the obsolete Netlify redirect URL after confirming no active app uses it.
5. Storage: make the unused public `Globall Cloud` archive bucket private.
6. Storage: move the two non-image objects out of the public `avatars` bucket into a private bucket without deleting their contents; then restrict future avatar uploads to images with a reasonable size limit.
7. Keep `shipment-photos` public for now: the Product branch uses public object URLs for public shipment tracking and proof-of-delivery photos. Only listing remains staff-restricted.

## Findings deliberately not changed

- `supabase-dbdev` is installed in `public` but is not relocatable; the previous audit found no anonymous grants. It was not dropped.
- 160 unused-index notices are informational; no indexes were dropped without workload evidence.
- The Anonymous Access Policies advisor still emits static warnings for policies involving the `authenticated` role, including the new restrictive guard. Treat the successful JWT claim test and the effective policy as the access-control evidence; do not remove protections merely to silence the static advisor.
