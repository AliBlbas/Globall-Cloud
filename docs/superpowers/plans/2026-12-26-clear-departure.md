# A load leaves in clear steps: plan

**Goal:** what is left and the next button are always on the screen when a load is sent.
**Spec:** `docs/superpowers/specs/2026-12-26-clear-departure-design.md`

## Global constraints

- English digits; no emojis in new texts; the word is "بار". Every new text in Sorani, Arabic and English (`app/messages-staff.js`).
- The page never decides who may send: `set_load_status` with `pass` and `reason` stays as it is.
- Buttons at least 44 px high on a phone. Colours come from the variables of the console.

## Review focus

- A scan answer that arrives while the reason page is open. The number there must follow; the page closes when nothing is left.
- A second member of staff sends the load meanwhile: the window must show the record, not an active button.
- The list cannot be read (no network): the button stays off, also for a manager.
- A reason of the old kind (free text) in the record is shown as it was written.
- A load opened with "0" and "00": two different numbers.

### Task 1: the window "Check and send"
Files: `gc-cargo-ops-20261212.js` (`loading`), `gc-staff-cargo-loads-20261211.css`, `gc-staff-cargo-loads-20261211.js` (name of the button), `app/messages-staff.js`; tests `outbound-loading`, `loading-network`.
- [ ] Tests first: foot on the screen at 390 and 320 px, line and numbers, warehouse / manager, reason page, back, own words, three languages, record.
- [ ] Build, run, break on purpose.

### Task 2: the page of one load
Files: `gc-staff-cargo-loads-20261211.js` (`drawLoad`), `app/staff-workspace.js` (`enhanceCargo`), `app/staff-workspace.css`; test `cargo-responsive`.
- [ ] Tests first: one coloured button, folded tools at 900 and visible at 901 px, nothing lost, small numbers in one row.
- [ ] Build, run, break on purpose.

### Task 3: end of the weighing
Files: `gc-cargo-ops-20261212.js` (`weigh`), css; test `erbil-weigh`.
- [ ] Tests first, build, break on purpose.

### Task 4: a used load number
Files: `gc-staff-cargo-loads-20261211.js` (`newLoad`); test `cargo-responsive`.
- [ ] Tests first, build, break on purpose.

### Task 5: everything together
- [ ] All Chromium suites, WebKit for the changed ones, `npm test`, contracts, pictures before and after, pull request as a draft.
