# Weighing in Erbil: plan

**Goal:** one short list per load where a weight records the arrival, prices the line and tells the customer.
**Spec:** `docs/superpowers/specs/2026-12-24-erbil-weigh-design.md`

## Global constraints
- Kurdish, Arabic and English; English digits; "بار", never "کارگۆ"; no emojis in new texts.
- Roles without money access never receive a price, an amount or a hint of one.
- No database change. `cargo-loads` is deployed by hand after a byte comparison and the owner's yes.

## Review focus
1. Photo saved first, weight later: the customer must still hear the price (Task 1).
2. A repeated save after a lost reply must not send a second notice (Task 1).
3. "١٤٫٢" and "14,2" must both be 14.2 (Task 2).
4. A weight typed ten times too large must not reach the customer on one press (Task 2).
5. Staff change on a shared phone while the list is open: nothing may be sent for the other person (Task 2).

### Task 1: server function
Files: `supabase/functions/cargo-loads/index.ts`, `tests/staff-functions.behavior.mjs`.
`erbil_arrive` takes a manager's `rate_usd_per_kg` or fills an empty price, refuses 0, gives a new notice key when the
measure or price changed, and returns `customer: { whatsapp_phone, has_account } | null`. `erbil_scan` reports
`weigh_needed` until the line has its measure.
- [x] Failing tests, code, run, commit.

### Task 2: the list
Files: `gc-cargo-ops-20261212.js`, `gc-cargo-ops-20261212.css`, `gc-staff-cargo-loads-20261211.js`,
`app/messages-staff.js`, `tests/erbil-weigh.browser.mjs`, `scripts/test-warehouse-release.sh`.
`gcCargoOps.weigh(load, itemId = null, back = null)`; opened by `[data-weigh-open]` on the load, the line button and the scan result.
- [x] Failing browser test, code, run in Chromium and WebKit, commit.

### Task 3: whole check
- [ ] `npm test`, build, related suites in both engines, pictures in both themes, draft PR, owner's yes, then live:
      function first, page second.
