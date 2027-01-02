#!/usr/bin/env bash
# Test the exact static build without accounts, production access or any deployment credentials.
set -euo pipefail
export GC_SITE_URL='https://globall-local.test'
node tests/harness/dev-server.mjs 8788 &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
for n in {1..60}; do
  kill -0 "$server"
  if curl -fs -o /dev/null http://127.0.0.1:8788/staff-os-v5.html; then break; fi
  sleep 0.25
done
kill -0 "$server"
curl -fsS -o /dev/null http://127.0.0.1:8788/staff-os-v5.html

for engine in chromium webkit; do
  export GC_BROWSER_ENGINE="$engine" GC_BROWSER_ENGINES="$engine"
  echo "Checking customer session switching on $engine"
  timeout 90 node tests/e2e/customer-session-switch.mjs
  for suite in account-navigation mobile-app staff-desk staff-asset-recovery cargo-module-recovery staff-start-steady staff-security staff-assurance staff-access hardware-scanner scanner-lifecycle barcode-fallback carton-packing cargo-labels staff-printing mobile-printing warehouse-stock warehouse-sections warehouse-offline work-queue \
    stock-finder outbound-loading loading-network cargo-responsive cargo-origin-weight cargo-intake-photos cargo-photo-waybills dubai-photo-review dubai-final-review cargo-piece-split cargo-group-photos cargo-remove-tracking cargo-pricing staff-pricing market-fx erbil-receipt erbil-receipt-manifest erbil-tracking cargo-customer-check erbil-weigh erbil-register erbil-label-scan erbil-label-camera erbil-network \
    portal-invitations portal-activation portal-cargo-photos portal-parcel-gallery customer-accounts customer-directory customer-new customer-inbox staff-inbox staff-alert-priorities staff-customer-support staff-management-report portal-erbil-receipt portal-large-account portal-network portal-finance finance-balances finance-receipts customer-journey erbil-instructions \
    iraq-delivery carrier-cash customer-shortcuts customer-delivery staff-dispatch staff-readability portal-simple portal-address device-alerts portal-settings whatsapp-preferences portal-readability public-readability public-pages; do
    echo "Checking $suite on $engine"
    timeout 180 node "tests/$suite.browser.mjs"
  done
  echo "Checking stock revisions and rack labels on $engine"
  timeout 180 node tests/staff-inventory.browser.mjs
  timeout 180 node tests/rack-label.browser.mjs
done
