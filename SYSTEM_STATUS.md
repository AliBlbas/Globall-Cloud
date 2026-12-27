# Globall Cloud deployment guide

Updated 26 December 2026. Check the deployed services before relying on a historical release ID.

## Live routes

- Cloudflare Pages serves the customer portal at `https://globallcloud.com/`. The public tracking form is at `/#track`. The public tracking information page is at `/tracking/`.
- The staff entry at `/staff` serves the same Staff OS V5 application as `/staff-os-v5`. The application checks the session and any required second factor before showing staff information.
- Both workspaces share the Kurdish, Arabic and English preference. Never send a setup key, sign-in token or activation URL in a bug report.
- Verify `/release.json` against the current `Product` commit after the Pages job finishes. A merged change may still be in the deployment queue. Check `/api/ready` for an actual upstream readiness check. The lightweight `/api/health` route confirms that Pages middleware is running.

## Server and database rollouts

Supabase hosts Auth, PostgreSQL, Storage and Edge Functions. Pages and Edge Functions have separate deployment paths. A matching web commit does not establish that an Edge Function or migration has shipped.

1. Run `npm test`, `npm run test:contracts`, `bash scripts/validate-production.sh`, `python3 scripts/validate-assets.py` and `npm run build`. Run the release browser checks with `bash scripts/test-warehouse-release.sh` against the local build.
2. Check `supabase/config.toml` against each function's gateway policy with `python3 scripts/verify-function-config.py`. Python 3.11 or later is required. The list of handler-level exceptions includes public data, login, callbacks and protected server jobs. Never change a JWT setting simply to get past a failed test.
3. Apply compatible migrations first. Keep the recorded version and SQL in sync with migration history. Test writes, reads and role boundaries on disposable data. Run the isolated SQL fixtures in `tests/customer-inbox.sql` and `tests/staff-alerts.sql` only on a clean local test cluster.
4. Compare existing Edge Function versions, shared imports and JWT settings before deploying changed functions. The automatic workflow handles selected services. Inventory source-only handlers and older deployed code separately. A new config entry does not authorize deploying a retired handler.
5. Confirm service status and source after deployment, then verify the Pages commit, public routes, browser checks and cache fingerprints. Check the latest backup and its restore drill separately.

## Status of the 10 December review

At the 26 December review, all active Edge Function names had a corresponding repository entry. `shipment-tracking-update` and `warehouse-receipt-proof` were source-only. No legacy handler was activated. Anonymous sign-in was disabled. Shipment photos were private. The shop UI was retired and the order function was not executable by customer sessions. Catalogue access is a separate business decision.

Public and staff pages use local, versioned SDK assets. Keep the HTML and static header policies aligned with the configured Supabase project. Recheck live response headers whenever either policy changes. Review any remaining origin differences individually before updating older functions.
