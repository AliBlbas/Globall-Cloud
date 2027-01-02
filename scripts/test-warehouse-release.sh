#!/usr/bin/env bash
# Test the exact static build without accounts, production access or any deployment credentials.
# Alone it checks everything. The release workflow shares the checks between machines:
#   GC_RELEASE_ENGINES=webkit GC_RELEASE_PART=2/3   every third check in WebKit, from the second one on
#   GC_RELEASE_LIST=1                               only print the checks (tests/release-parts.behavior.mjs)
set -euo pipefail
export GC_SITE_URL='https://globall-local.test'
read -ra engines <<< "${GC_RELEASE_ENGINES:-chromium webkit}"
[ "${#engines[@]}" -gt 0 ] || { echo 'No browser chosen.' >&2; exit 2; }
for engine in "${engines[@]}"; do
  case "$engine" in chromium|webkit) ;; *) echo "Unknown browser: $engine" >&2; exit 2;; esac
done
if [[ ! "${GC_RELEASE_PART:-1/1}" =~ ^([1-9])/([1-9])$ ]] || (( BASH_REMATCH[1] > BASH_REMATCH[2] )); then
  echo "Unknown part: $GC_RELEASE_PART" >&2; exit 2
fi
part="${BASH_REMATCH[1]}" parts="${BASH_REMATCH[2]}"

# check <seconds> <name> <file>: run it when it belongs to this part.
check() {
  number=$((number + 1))
  if (( (number - part) % parts != 0 )); then return 0; fi
  if [ -n "${GC_RELEASE_LIST:-}" ]; then echo "$engine $3"; return 0; fi
  echo "Checking $2 on $engine"
  timeout "$1" node "$3"
}

if [ -z "${GC_RELEASE_LIST:-}" ]; then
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
fi

for engine in "${engines[@]}"; do
  export GC_BROWSER_ENGINE="$engine" GC_BROWSER_ENGINES="$engine"
  number=0
  check 90 'customer session switching' tests/e2e/customer-session-switch.mjs
  for suite in account-navigation mobile-app staff-desk staff-asset-recovery cargo-module-recovery staff-start-steady staff-security staff-assurance staff-access hardware-scanner scanner-lifecycle barcode-fallback carton-packing cargo-labels staff-printing mobile-printing warehouse-stock warehouse-sections warehouse-offline work-queue \
    stock-finder outbound-loading loading-network cargo-responsive cargo-origin-weight cargo-intake-photos cargo-photo-waybills dubai-photo-review dubai-final-review cargo-piece-split cargo-group-photos cargo-remove-tracking cargo-pricing staff-pricing market-fx erbil-receipt erbil-receipt-manifest erbil-tracking cargo-customer-check erbil-weigh erbil-register erbil-label-scan erbil-label-camera erbil-network \
    portal-invitations portal-activation portal-cargo-photos portal-parcel-gallery customer-accounts customer-directory customer-new customer-inbox staff-inbox staff-alert-priorities staff-customer-support staff-management-report portal-erbil-receipt portal-large-account portal-network portal-finance finance-balances finance-receipts customer-journey erbil-instructions \
    iraq-delivery carrier-cash customer-shortcuts customer-delivery staff-dispatch staff-readability portal-simple portal-address device-alerts portal-settings whatsapp-preferences portal-readability public-readability public-pages; do
    check 180 "$suite" "tests/$suite.browser.mjs"
  done
  check 180 'stock revisions' tests/staff-inventory.browser.mjs
  check 180 'rack labels' tests/rack-label.browser.mjs
done
