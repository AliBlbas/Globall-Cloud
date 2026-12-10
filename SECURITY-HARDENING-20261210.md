# Security hardening — 2026-12-10

Production Supabase project: `ahslifnthiwfkmaswjno`.

## Applied on live (mirrored in this repo)

| Area | Change | Revert |
|---|---|---|
| Edge functions | `staff-command-v5`, `global-cloud-operations`, `staff-shipment-editor` now in git, `verify_jwt=true`, role-gated, branch-scoped, money fields redacted for non-finance roles, internal errors masked | redeploy previous version |
| Edge functions | `rapid-responder` and `staff-v5-data` replaced by 410 stubs (`endpoint_retired`). Delete them from the Supabase dashboard when convenient (the MCP cannot delete functions). | n/a |
| Auth data | 2 unused anonymous users deleted | n/a |
| DB | `shop_place_order` no longer executable by `authenticated` (shop retired, 0 orders ever) | `GRANT EXECUTE ... TO authenticated` (see migration `20261210135747`) |
| Storage | `shipment-photos`: public listing policy replaced by staff-only SELECT; public object URLs unchanged | recreate `shipment_photos_public_read` |
| DB | Empty template functions `function_()`, `function_(uuid)`, `function_name()` dropped | recreate as empty plpgsql |
| Frontend | Floating `supabase-js@2` CDN tags replaced by same-origin `/vendor/supabase.js` (pinned 2.120.0); CSP `connect-src` pinned to the production project; Netlify origin removed everywhere | revert PRs |

## Still open (needs the project owner)

1. Supabase Dashboard → Authentication: turn off anonymous sign-ins, enable leaked-password protection, set OTP expiry below 1 hour, remove the Netlify redirect URL.
2. GitHub billing lock: Actions jobs do not start, so no CI gate runs before Cloudflare Pages deploys `Product`.
3. `xlsx@0.18.5` (loaded from a CDN in Staff OS) has known CVEs; the fixed 0.20.x build must be supplied as a file and self-hosted.
4. CDN scripts without SRI: jsbarcode, xlsx, zxing, leaflet, qrcode (hashes computed from npm tarballs are in the session notes; qrcode has to be self-hosted).

## Reviewed and intentionally left as is

- `supabase-dbdev` extension in `public`: it only owns `dbdev.install()` in its own schema, no grants to anon. Not relocatable; dropping it is not reversible offline.
- The 83 "anonymous access policies" lint warnings: policies written `TO public` that all require `auth.uid()` / `is_staff()`. Real anonymous reads are limited to: FX rate row, active delivery options, active shipping rates, enforced operational policies, active warehouse locations, active shop products (retired shop), avatars bucket.
- Public `shipment-photos` bucket: required for public tracking photo URLs.
