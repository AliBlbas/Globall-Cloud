# Carton labels: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Printing labels never changes the number of cartons, and codes made by mistake can be removed.

**Architecture:** The `cargo-loads` function decides how many codes a line may still get and which ones are too many,
by the same counting rule as the view `gc_erbil_receipt_lines`. The goods page shows only the part that applies; name labels are
drawn by the page without a request. No database change.

**Tech Stack:** Supabase Edge Function (Deno), plain browser JavaScript, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-26-carton-labels-design.md`

## Global constraints

- No migration. The function works with the page of today, and the page works with the function of today.
- Kurdish, Arabic and English; English digits; no emojis on this card.
- `rates || atOrigin` may make codes; `rates` (not closed) or `atOrigin` while receiving may remove them.
- Live rows are not corrected by this change. Nothing goes live before the owner says yes.

## Review focus

- A carton is scanned in Erbil between opening the page and pressing "remove": its code stays.
- Parcels are packed into an outer carton: no code is offered for removal, the count is not simple there.
- The number typed is larger than the cartons without a code: refused with the reason, nothing is made.
- 300 labels, a very long customer name, a name without a GC code, a customer code of 8 characters: still readable.
- The answer to "make" is lost and staff press again: the second request is refused because the cartons have codes.

## Task 1: the server

**Files:** `supabase/functions/cargo-loads/index.ts`, `tests/staff-functions.behavior.mjs`

**Produces:** `labels: { room, extra }` in `view=item`; `stickers` → 409 `{ code: 'labels_full', room }`;
`remove_stickers { item_id, count }` → `{ removed }`, 409 `{ code: 'labels_changed' }`; `receive` with a courier number
and `stickers` → `sticker_set.stickers[0].code` is the courier number; `update_item { delivered }` moves the loose cartons.

- [x] Write the tests of every rule in the spec's server section and for each role; see them fail.
- [x] Implement `lineLabels(line, parcels)`, `removeStickers`, the limit in `makeStickers`, `own` in `registerStickers`,
      and the carton update in `updateItem`; see them pass.

## Task 2: the label sheet

**Files:** `gc-cargo-stickers-20261211.js`

**Produces:** `label()` without a code draws no barcode, no QR and no code line, and a large code or name;
`gcCargoStickers.names(root, set, { count, place })` draws the panel; `mount` without emojis.

- [x] Browser test: sheet with 25 name labels, "n / N", no barcode; then implement.

## Task 3: the goods page

**Files:** `gc-staff-cargo-loads-20261211.js`, `gc-staff-cargo-loads-20261211.css`, `app/messages-staff.js`

- [x] Browser suite `tests/cargo-labels.browser.mjs` for the four parts of the card, the roles, the refusals, the
      double tap on "save", three languages, both themes, 320 to 1280 px; then implement.

## Task 4: checks and pictures

- [x] `npm test`, contracts, every browser suite in Chromium, the affected ones in WebKit; mistakes on purpose.
- [x] Pictures for the owner; draft PR.

## Task 5: whole labels from an iPhone

**Files:** `gc-cargo-stickers-20261211.js`, `tests/cargo-labels.browser.mjs`, `tests/label-reader.behavior.mjs`,
`tests/carton-packing.browser.mjs`

- [x] Print today's sheet with Safari's engine (WebKitGTK, "print to file") and look at the pages.
- [x] Test: the sheet at the widths Safari uses, whole rows, one sheet of label paper each, eight on A4, white paper in both
      themes, nothing to see on the screen, the sheet stays until the page is touched, two taps print once; see it fail.
- [x] Rows of fixed width without clipping, lower labels, line heights for the text, the sheet stays until a touch.
- [x] 61 prints on 6 papers with Safari's engine: right number of pages, every barcode and QR code read back at 203 dpi.

## Task 6: the other things staff print

**Files:** `gc-staff-invoice-system-20261116.js`, `gc-cargo-ops-20261212.js`, `app/staff-management-report.js`, `staff-os-v5-20261017.js`,
`gc-staff-receipt-label-studio-20261203.js`, `gc-staff-carton-tools-20261017.js`, `safari-compat-elite.css`, `app/staff-workspace.css`,
`gc-staff-console-polish-20261216.css`, `tests/staff-printing.browser.mjs`

- [x] Print each of them with Safari's engine and look at the sheets.
- [x] Suite `staff-printing` for the faults found; see each check fail, then correct the page; add it to the release list.
- [x] Print them again: right number of sheets, logo, codes and colours there; mistakes on purpose.
