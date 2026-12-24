# Simpler Customer Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the customer six pages instead of ten, one card per load, and one page for each load.

**Architecture:** The present portal page stays one document with views. `entries()` in `app/portal.js` changes from one row per goods line to one row per load, shipment or loose warehouse receipt, and every list, counter and search reads it. The drawer is replaced by a `load` view with its own address.

**Tech Stack:** Plain HTML, CSS and JavaScript in `index.html`, `app/portal.js`, `app/portal.css`; Playwright suites in `tests/`.

**Spec:** `docs/superpowers/specs/2026-12-24-simple-customer-pages-design.md`

## Global Constraints

- No server, database or service worker change. No new script and no new stylesheet tag (six scripts and three stylesheets are pinned).
- Every text exists in Sorani, Arabic and English; digits are always English.
- One word for goods and loads: "بار". No "کارگۆ", no "تڕێلە", no customs or border stop, no emoji, no illustration.
- Colours come only from the tokens at the top of `app/portal.css`.
- Touch targets are 44px or more; no sideways scroll from 320px up.
- No request for details before a tap; recipient and address never in an address bar or browser storage.
- Links in old messages (`/#cargo`, `/#shipmentsSection`, `/#notifications` …) keep working.

## Review Focus

- A load with goods in different states (one delivered, one partly checked, one still on the road): the card must not say "ready" or "delivered".
- A refresh or a language change while the choice form holds typed text: the text and the focus stay.
- `#load/<id>` for a load that is not (or no longer) in the account, `#load` alone, and ids with `/`, spaces or non-Latin letters.
- A new customer with nothing at all: the home page says what to do next instead of showing empty boxes.
- A blocked account or a failed read: no name of goods, amount or count from before stays on any page.

---

### Task 1: One entry per load

**Files:** Modify `app/portal.js` (`entries`, `entrySearchText`, status texts). Test: `tests/portal-simple.browser.mjs` (new), `tests/portal-erbil-receipt.browser.mjs`.

**Interfaces — Produces:**
- `entries(): Entry[]`, `Entry = { key, kind: 'load'|'shipment'|'receipt', code, name, lines, shipment, receipt, step: 0|1|2|3, active, choice, at }`
- `entryOf(kind, id): Entry | undefined`; `entry.key` is `kind + '/' + encodeURIComponent(id)` and is also the page address.
- `entryState(entry): { place, note, icon, tone }`, `placesHtml(entry)` (the four steps).

- [ ] Write the failing test: the test customer's load 53 (one kind in Erbil, one delivered) is one card with both names and "5" cartons, step 3 of 4, never "delivered"; a load with every line delivered is under the delivered heading; a load with one partly checked line says "part of your goods has arrived".
- [ ] Run `node tests/portal-simple.browser.mjs`; expected: fails on the missing card.
- [ ] Implement; a line still `shipped` whose load has arrived counts as in Erbil and waiting for checking. The entry's place is the least advanced line that is not delivered.
- [ ] Run again; expected: the card checks pass. Commit.

### Task 2: Six pages, home and my loads

**Files:** Modify `index.html`, `app/portal.js` (router, counters, home, list), `app/portal.css`, `app/portal-polish-20261216.css`, `app/messages-portal.js`. Test: `tests/portal-simple.browser.mjs`, `tests/portal-large-account.browser.mjs`, `tests/customer-shortcuts.browser.mjs`.

**Interfaces — Consumes:** `entries()`. **Produces:** `loadCard(entry)` → `<article class="load-card" data-load="KEY">` with `a.load-open[href="#KEY"]` and, only when `entry.choice`, `button[data-erbil-open="LINE"]`; `#homeLoads`, `#whereStrip [data-shipment-filter=all|dubai|road|erbil]`, `#shipmentList`, `#kpiShipments`, `#kpiDue`.

- [ ] Failing tests: the menu holds exactly `overview, shipments, requests, finance, messages, settings`; every old address opens its new page; the counters equal the number of cards; loads that need a choice come first; the search field appears from nine cards; home shows two cards, and a new customer gets a next step.
- [ ] Implement, with the values of the approved pictures.
- [ ] Run the three suites; expected: PASS. Commit.

### Task 3: One load page

**Files:** Modify `index.html` (view `load`, drawer removed), `app/portal.js`, `app/portal.css`, `gc-case-ui.js` (labels keep an icon). Test: `tests/portal-simple.browser.mjs`, `tests/customer-journey.browser.mjs`, `tests/customer-delivery.browser.mjs`, `tests/erbil-instructions.browser.mjs`, `tests/customer-care.browser.mjs`, `tests/customer-activity.browser.mjs`.

**Interfaces — Consumes:** `entryOf`, `placesHtml`. **Produces:** `renderLoad()`, `#loadBody`, `[data-cargo-line]`, `[data-onward]`, `[data-journey]`, `[data-open-care]`, `.back-link`.

- [ ] Failing tests: the address opens the page after a reload; back returns to the same place in the list; the choice button opens the form with exactly one read; typed text survives a refresh and three languages; an unknown address says the load is not there; a blocked account empties the page.
- [ ] Implement. A load with one kind of goods shows its facts at once; with several, each kind is a row that opens, twelve at a time, with totals over all of them.
- [ ] Run the six suites; expected: PASS. Commit.

### Task 4: New load, money, notices

**Files:** Modify `index.html`, `app/portal.js` (`FIN_WORDS`), `app/messages-portal.js`. Test: `tests/portal-simple.browser.mjs`, `tests/portal-finance.browser.mjs`, `tests/finance-documents.browser.mjs`.

- [ ] Failing tests: tracking numbers are the first card of "new load"; documents and proofs of delivery are on the money page only when there are any; no text says "کارگۆ".
- [ ] Implement, run, commit.

### Task 5: Everything together

**Files:** Modify `tests/validate.mjs`, `scripts/production-contracts.mjs`, `scripts/test-warehouse-release.sh`, `tests/harness/portal-screens.mjs`, `tests/harness/screens.mjs`, `tests/site-languages.browser.mjs`.

- [ ] Update the pinned checks to the new names without dropping what they protect.
- [ ] Run `npm test`, every portal suite in Chromium and WebKit, and the readability suite in both themes.
- [ ] Look at every page at 320, 390, 768 and 1360 pixels, by day and night, in three languages. Commit, push, draft PR.
