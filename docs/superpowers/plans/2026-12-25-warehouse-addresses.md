# Warehouse addresses: plan

**Goal:** a customer opens one page, taps a line and has the exact warehouse address, with their own GC code
in it, ready to paste into a shop's form or to send to a seller in China.

**Architecture:** the existing table `gc_warehouse_addresses` gets the lines of the form. The portal reads
the active rows with the customer's own session and a module that is loaded on demand draws the page. No
Edge Function changes.

**Tech stack:** Postgres (RLS), plain JS module, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-warehouse-addresses-design.md`

## Global constraints

- Texts in Kurdish (Sorani), Arabic and English; digits 0-9; no emojis; "بار", never "کارگۆ".
- A place without confirmed lines never shows an address. China by sea and the USA stay without lines.
- The menu keeps six items. The address on the invoice does not change.
- Order live: migration first, then the page. The old page does not read the new columns.

## Review focus

- An account without a name: the server answers with the e-mail address or "Customer". Neither may land on a parcel; the GC code stands there instead.
- The clipboard is refused (browsers inside other apps): a second way to copy, and only then a message with the value.
- The customer goes to the shop's app and returns: the portal reads the account again, and the check marks, the chosen place and the focus stay.
- A row with an unsafe map link or with markup in a value: shown as text, never as a link or as markup.
- Leaving the page or the account while the rows are on their way: the late answer changes nothing.

### Task 1: database
Files: `supabase/migrations/<version>_customer_warehouse_addresses.sql`, `tests/warehouse-addresses.sql`.
Produces: columns `fields jsonb`, `supplier_note text`, `phones text[]`, `map_url text`, `closed_days smallint[]`.
A line is `{key, label, value, prefix?, alt?, pick?}`; `value` is a text or `{ckb, ar, en}`; `{code}` and `{name}` stand for the customer.
- [x] Failing SQL test: a customer reads active rows only, a visitor none; a warehouse role can no longer write, an administrator can; a wrong `fields`, an `http:` map and day 7 are refused; Dubai has the new address in both tables; China by sea and the USA have no lines.
- [x] Migration, run every SQL suite, commit.

### Task 2: the page
Files: `app/warehouse-addresses.js` (new), `app/portal.js`, `index.html`, `app/portal.css`, `app/messages-portal.js`,
`tests/portal-address.browser.mjs` (new), `tests/harness/mock-supabase.mjs`, `tests/harness/portal-screens.mjs`.
Produces: `mount({ host, read, copy, account, choose, contact }) -> { open(place), redraw() }`:
`read()` resolves to the rows, `copy(value, message)` to true or false, `account()` to `{ code, name }`,
`choose(place)` puts the place in the address bar; `copyText(value, message)` in the portal returns the same true or false.
- [x] Failing browser test: ways in, order of the lines, exact copied values, check marks, copy all, China text, places without lines, Erbil, no code, blocked account, direct links, failed and late reading, unsafe rows, three languages, 320px.
- [x] Module and page, run in Chromium and WebKit, commit.

### Task 3: whole check
- [x] Pinned page list (`scripts/production-contracts.mjs:128`), `scripts/test-warehouse-release.sh`, `npm test`, build, customer suites in both engines, draft PR.
- [ ] Pictures for the owner and their yes.
- [ ] Apply the migration (`apply_migration` gives it a version of its own: rename the file and the `\ir` line in `tests/warehouse-addresses.sql` to match), then publish the page.
