# Erbil load registration: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Super Admin and Admin register a load in Erbil that the origin could not register, with everything it holds.

**Architecture:** The load is inserted as `arrived` by the `cargo-loads` function. Each goods line is saved by one
database function (line, stickers, arrival, weight and price together). A new staff script draws the two forms.

**Tech Stack:** PostgreSQL 17, Supabase Edge Function (Deno), plain browser JavaScript, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-erbil-load-registration-design.md`

## Global constraints

- Only `super_admin` and `admin`; checked in the function (`can.register`) and in the database.
- Kurdish, Arabic and English; English digits; the word "بار"; no emojis or pictures in new texts.
- The rule of the checked departure (`private.gc_recheck_loading`) stays for every line of the origin.
- Nothing goes live before the owner says yes. Live order: migration, function (after a byte comparison), page.

## Review focus

- The answer to a save is lost and staff press again: one line, one set of stickers, one notice.
- Two people save the same customer and type at the same moment: the second one is asked, never merged silently.
- The load is closed or the goods are delivered while the form is open: refused with a clear text, typed data stays.
- Kurdish digits, a decimal comma or a `GC 244` with a space: read as typed.
- The account changes while the form is open: the form closes and nothing is sent under the other name.

## Task 1: database

**Files:** create `supabase/migrations/20261225211728_erbil_load_registration.sql`,
`tests/support/loads-fixture.sql` (the real load migrations inside the rolled-back test transaction),
`tests/erbil-registration.sql`.

**Produces**
- `cargo_loads`: `registered_in_erbil boolean`, `goods_dates date[]`, `declared_cartons integer`,
  `declared_weight_kg numeric(10,2)`, `declared_cbm numeric(10,3)`; `cargo_load_items.registered_in_erbil boolean`.
- `cargo_erbil_register_line_v1(p_load uuid, p_actor uuid, p_line jsonb, p_codes text[], p_add_to uuid) returns jsonb`:
  `{item}`, `{item, repeated: true}` or `{exists: item, measured, locked}`.
- `cargo_erbil_delete_load_v1(p_load uuid, p_actor uuid) returns void`.
- Errors: `gc_forbidden`, `cargo_load_not_found`, `cargo_load_closed`, `cargo_load_not_arrived`, `cargo_register_invalid`,
  `cargo_register_weight`, `cargo_register_changed`, `cargo_already_delivered`, `cargo_goods_out`, `cargo_load_not_empty`.

- [x] Fixture and tests first; run them on PostgreSQL 17 and see them fail because the function is missing.
- [x] Migration; the suite passes; the other SQL suites still pass.
- [x] Commit.

## Task 2: server function

**Files:** `supabase/functions/cargo-loads/index.ts`, `tests/staff-functions.behavior.mjs`.

**Produces**
- `can.register`; `loadOut` with `registered_in_erbil`, `goods_dates`, `declared_cartons`, `declared_weight_kg`, `declared_cbm`;
  `itemOut` with `registered_in_erbil`.
- JSON `erbil_register_load {id, origin, mode, load_code, arrived_on, shipped_on, goods_dates, cartons, weight_kg, cbm, notes}`
  → `{load, already?}`; a used number → 409 `load_exists` with `load`.
- JSON `update_load` takes the same facts (not the route) for a load registered in Erbil; `erbil_delete_load {id}`.
- Multipart `erbil_register_line {load_id, request, gc_code | customer_label, item_type, boxes, pieces, weight_kg, cbm,
  rate_usd_per_kg, dates, add_to, photos}` → `{item, load, sticker_set, customer, notification, whatsapp_text, already?}`;
  same customer and type → 409 `line_exists` with `line`.
- `delete_item` of a line registered in Erbil also removes its arrival notices.
- The dashboard's cartons per day leave out stickers made in Erbil.

- [x] Tests first for each action, role and error; then the code; `npm test` and the contracts pass; commit.

## Task 3: staff page

**Files:** create `gc-erbil-register-20261225.js`; change `staff-os-v5.html`, `gc-cargo-sections-20261213.js` (button on the
Erbil list), `gc-staff-cargo-loads-20261211.js` (button and facts on the load page, error texts, kit),
`gc-cargo-ops-20261212.css` (`gcer-*`), `app/messages-staff.js`; create `tests/erbil-register.browser.mjs`; add it to
`scripts/test-warehouse-release.sh`.

**Produces:** `window.gcErbilRegister = { load(existing, open), goods(load), card(load, items) }`.

- [x] Browser suite first (phone width): who sees the buttons; the load form with days; the used number; the goods form with
  customer, price, unusual number, lost answer, existing line, photos, days; delete; three languages; light and dark.
- [x] Code; suite passes in Chromium and WebKit; the other load suites still pass; commit.

## Task 4: customer page

**Files:** `app/parcel-journey.js`, `app/portal.js`, their browser tests.

- [x] "Received at origin" is left out when that day is not before the Erbil scan; test first; commit.
- [x] Goods that came in pieces are counted in pieces, not as "0 cartons"; test first; commit.

## Task 5: finish

- [x] `npm test`, contracts, build, affected suites in both engines, SQL suites; draft pull request; pictures to the owner.
- [ ] After the owner's yes: migration, function, merge, live checks.
