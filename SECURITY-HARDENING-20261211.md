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


### 3. Branch-aware cash ledger and finance UI

Migrations:
- `20261211014500_branch_cash_ledger_v1.sql`
- `20261211020900_cash_ledger_positive_amount_guard.sql`
- `20261211021500_cash_ledger_audit_and_fx_integrity.sql`
- `20261211014600_branch_cash_finance_service_read.sql` (service-role SELECT only)

- Added explicit Hawler/Dubai branch fields to the existing cash ledger and origin/destination branch fields to transfers.
- Added currency/branch compatibility checks and a positive-amount check. Direction (`opening`, `in`, `out`) carries the sign; stored amounts must stay positive.
- Added an FX snapshot field so each non-USD cash movement can preserve the conversion used when it was recorded.
- Added a database constraint requiring a branch-assigned cash entry to include a date, the real recording staff ID, a unique source reference, and an FX snapshot (USD entries use 1:1).
- Added a restrictive insert policy requiring `recorded_by = auth.uid()` so Finance users cannot attribute a cash movement to another staff member.
- Granted the service role SELECT only on cash/loan/transfer ledgers; end-user access still goes through JWT/Finance validation and RLS-protected reads.
- Added `public.finance_branch_cash_balances` as a `security_invoker=true` view. Direct anonymous access is denied.
- Added the Staff OS branch-cash module and extended the Finance Edge Function to return branch balances, cash entries, loans, and transfers. The Finance API authenticates an active Finance/Admin staff member and uses the caller's authenticated client for RLS-protected ledger reads.
- Existing cash entries and transfers were not assigned to branches automatically.

Verification:
- 9 existing cash entries were retained; all 9 still have a NULL branch and NULL FX snapshot pending reconciliation.
- No existing cash entry has a zero or negative amount.
- All 9 historical branch-unassigned rows remain valid under the new database checks; no historical cash rows were modified.
- 3 existing transfers remain unassigned to source/destination branches.
- `authenticated` has SELECT/INSERT privileges required by Finance policies; `anon` has neither on the cash ledger.
- The positive amount check is installed and verified.
- `finance-control` is active (version 8, `verify_jwt=false` with mandatory internal JWT + active Finance/Admin validation).

### 4. Excel review safety and scale

- Updated the workbook parser to traverse populated worksheet cells sparsely rather than expanding the entire used-range matrix; very wide rows are serialized as compressed column/value pairs rather than arrays padded with thousands of nulls.
- Added a warning for very wide legacy rows that require manual mapping.
- Added 100-row server-side review pagination with whole-batch status counts.
- Restricted the Excel staging endpoint to active `super_admin`, `admin`, `accountant`, and `finance` staff; `verify_jwt=true` remains enabled.
- Restricted the Excel Review navigation item and direct tab route to the same Finance/Admin roles.
- The current `WSHKANI(8).xlsx` is staged only as a local source artifact. It has not been uploaded to production staging or imported into operational/customer/finance tables.

Workbook audit:
- 10 worksheets.
- 5,661 rows with at least two populated cells in the main freight worksheet.
- 4 formula errors found: `I1802` (`#NAME?`), `I1867` (`#VALUE!`), `AI5` (`#REF!`), and `AI7` (`#REF!`).
- These are surfaced for manual review; report/formula sheets are not treated as authoritative business transactions.
- Updated the Excel row API to return 100-row pages with whole-batch review counts.
- `excel-import-control` is active (version 7, `verify_jwt=true`, Finance/Admin-only staging review).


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
