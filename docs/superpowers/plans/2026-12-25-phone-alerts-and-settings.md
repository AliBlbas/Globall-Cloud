# Phone alerts and settings: plan

**Goal:** a customer switches phone alerts on with one tap, hears when a load leaves and arrives, and finds every
setting on one screen.

**Architecture:** two database functions are replaced and `cargo-loads` writes one more notice. In the portal the
module `app/device-alerts.js` owns everything about alerts on this device; the settings page becomes one card and rows.

**Tech stack:** Postgres, Deno Edge Function, plain JS module, Web Push, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-phone-alerts-and-settings-design.md`

## Global constraints

- Texts in Kurdish (Sorani), Arabic and English; digits 0-9; no emojis; "بار", never "کارگۆ".
- The lock screen shows no name, code or amount.
- The ids of the forms stay; every setting that can be changed today and has an effect can still be changed.
- Order live: database, then `cargo-loads`, then the page. The page of today works with both.

## Review focus

- The browser asks only while the tap is fresh (Safari): the question comes before any request to the server.
- The customer answers "no" to the browser: the card says where to change it, and nothing is saved.
- The server does not answer after the browser said yes: no half-registered phone stays behind, and the button is there again.
- An iPhone in Safari, an iPhone on the home screen and a browser inside another app each get their own instruction.
- Two taps, or a change of account while the request is on its way: one phone, for the right account.

### Task 1: server and database
Files: `supabase/functions/cargo-loads/index.ts`, `supabase/migrations/<version>_phone_alerts_in_one_tap.sql`,
`tests/staff-functions.behavior.mjs`, `tests/phone-alerts.sql`.
Produces: notice `kind='cargo_shipped'`, `event_key='cargo-load:<load id>:shipped'`; the reply of `set_load_status` has
`notified` (number) on a departure; `gc_push_preferences('enable')` works without a saved setting.
- [x] Failing tests: one notice for each account, both ways of departing, taken back, failures, refused departure; alerts without a saved setting, foreign accounts, kinds that wake a phone.
- [x] Function and migration, commit.

### Task 2: alerts on this device
Files: `app/device-alerts.js`, `app/alerts/worker.js`, `tests/device-alerts.browser.mjs`.
Produces: `GCDeviceAlerts.state(account) -> 'on'|'off'|'install'|'blocked'|'unsupported'`, answered at once from what this browser
knows; `card(root, link)` for the settings, `offer(root, wanted, link)` for the home page and `clear()` at sign-out.
`link` is `{ account, call(action, data), active(), changed(settings, note, kind) }`; `card` returns `{ refresh, redraw, phones, reset }`.
- [x] Failing browser test: one tap, order of question and request, first alert, refusal, server failure, iPhone steps, blocked, unsupported, other devices, stop, three languages.
- [x] Module and worker, commit.

### Task 3: settings page and offer
Files: `index.html`, `app/portal.js`, `app/portal.css`, `app/messages-portal.js`, `tests/portal-settings.browser.mjs` (new),
`tests/whatsapp-preferences.browser.mjs`, `tests/harness/portal-screens.mjs`, suites that open a form in the settings.
- [x] Failing browser test: order and height of the page, rows and what they show, channels that do not work are absent and keep their saved value, quiet hours, WhatsApp appears when ready, offer on the home page and closing it, notice opens the load.
- [x] Page, styles, texts, commit.

### Task 4: staff
Files: `gc-cargo-ops-20261212.js`, `gc-staff-cargo-loads-20261211.js`, `app/messages-staff.js`, `tests/outbound-loading.browser.mjs`.
- [x] The message after a departure says how many customers were told.

### Task 5: whole check
- [ ] `npm test`, contracts, build, customer and loading suites in both engines, draft PR, pictures for the owner and their yes.
- [ ] Apply the migration (rename file and `\ir` line to its version), deploy `cargo-loads` after comparing it with the live one, publish the page.
