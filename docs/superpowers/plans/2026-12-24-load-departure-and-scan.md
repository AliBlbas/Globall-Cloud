# Load departure and Dubai scanning: plan

**Goal:** a manager can send a load with a written reason, and the Dubai scan asks for a customer once.

**Architecture:** a new RPC writes the reason row and changes the status in one transaction; the existing
gate accepts an incomplete load only when that row exists. The page adds one form to the loading window and
one flag to the scan session.

**Tech stack:** Postgres (security invoker RPC, service role only), Deno Edge Function `cargo-loads`, plain JS.

**Spec:** `docs/superpowers/specs/2026-12-24-load-departure-and-scan-design.md`

## Global constraints

- Texts in Kurdish (Sorani), Arabic and English; digits 0-9; no emojis in new texts; "بار", never "کارگۆ".
- The full-scan route and its error codes do not change. No live load is touched.
- Order live: migration, then `cargo-loads`, then the page. Each step works with the older next step.

## Review focus

- A reason sent for a load that became complete meanwhile: normal departure, no reason stored.
- Two managers press send together: one departs, the other gets "the load changed".
- A held or unlabelled unit: allowed with a reason, and counted in the record.
- A faint label after the one answer, then a clear label of another customer: must stop.
- A backup made before this change still restores.

### Task 1: database
Files: `supabase/migrations/20261224193959_departure_with_reason.sql`, `tests/outbound-loading.sql`,
`scripts/backup/restored-access.sql`, the suites that include the dispatch migrations.
Produces: `public.gc_dispatch_with_reason_v1(p_load uuid,p_actor uuid,p_pass int,p_reason text) returns public.cargo_loads`;
errors `gc_forbidden`, `gc_loading_changed`, `gc_loading_reason`, `gc_loading_incomplete` (empty load);
board fields `reason`, `expected`, `registered`, `held`, `problems` for a departed load.
- [ ] Failing SQL tests, run, migration, run every SQL suite, commit.

### Task 2: server function
Files: `supabase/functions/cargo-loads/index.ts`, `tests/staff-functions.behavior.mjs`.
`set_load_status` with `{status:'shipped', pass, reason}` calls the RPC; `gc_loading_reason` becomes 400 `reason_required`.
- [ ] Failing tests (manager, warehouse account, accountant, short reason, wrong pass, no reason), code, run, commit.

### Task 3: loading window
Files: `gc-cargo-ops-20261212.js`, `gc-staff-cargo-loads-20261211.css`, `app/messages-staff.js`, `tests/outbound-loading.browser.mjs`.
- [ ] Failing browser test (manager sees the form, warehouse account does not, short reason refused, record shows the reason), code, run in Chromium and WebKit, commit.

### Task 4: one question per scan
Files: `gc-label-reader-20261211.js`, `gc-cargo-ops-20261212.js`, `app/messages-staff.js`, `tests/cargo-customer-check.browser.mjs`.
- [ ] Failing browser test (second faint label is not asked, other/multiple still stop, list shown), code, run, commit.

### Task 5: whole check
- [ ] `npm test`, build, related suites in Chromium and WebKit, draft PR, owner's yes, then live in the order above.
