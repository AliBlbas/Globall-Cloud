# Accounts for customers who have goods: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the owner gives a customer who has goods an account with one button, and the customer opens it with one field.

**Architecture:** `account-admin` learns to answer the short list (`invites {with_goods:true}`) and to renew one link
(`invite {renew:true}`). The staff page gets one more window in `gc-staff-customer-onboarding-20261213.js` that uses the
helpers of the two windows already there; the list of all customers stays as it is. The portal changes only the
activation form and the help under the sign-in button.

**Tech Stack:** plain browser JavaScript, Supabase Edge Functions (Deno), Playwright suites run with Node.

**Spec:** `docs/superpowers/specs/2026-12-26-customer-accounts-design.md`

## Global Constraints

- Super Admin only; every rule is checked on the server; no change of sign-in rules, JWT or the 12 characters.
- No database migration. `customer-activate` is not changed.
- No emojis or symbols in new texts. English digits. Everything in Sorani, Arabic and English.
- A link is never stored, logged or left in the page's HTML. WhatsApp is opened with `rel="noopener noreferrer"`.
- Nothing is sent by itself, and the page never says that a message was sent.
- Readable in light and dark at 320, 390 and 1,280 px; buttons at least 44 px high on phones.

## Review Focus

1. The answer is lost after the tap: the link may exist. The list is read again and the row offers "ناردنەوە". (Task 3)
2. Two quick taps on one row, or taps on two rows: one request at a time, one link each. (Task 3)
3. Phone, code or link changed elsewhere since the list was read: refused, said in words, list read again. (Task 3)
4. The browser blocks WhatsApp after the wait, or the window is closed: the green button is still there. (Task 3)
5. The page is newer than the server and gets the full list without `goods`: show nothing instead of 1,042 rows. (Tasks 3, 4)

---

### Task 1: Server

**Files:** Modify `supabase/functions/account-admin/index.ts` (`importPhone`, `listInvites`, `inviteOne`, `inviteCustomers`, the
`invites` route); `tests/support/supabase-client-stub.mjs` (`auth.admin.listUsers`); Test `tests/staff-functions.behavior.mjs`.

**Interfaces, produces:**
- `invites {with_goods:true}` → `{ok, expires_in_days, customers:[<fields of today> + goods:[{place:'dubai'|'china'|'usa'|'way'|'erbil'|'delivered', cartons:number, pieces:number}]]}`,
  goods still with us first, then the newest line first.
- `invite {ids:[one], review:[one], renew:true, confirm_shared?}`; activity log detail `renewed:true` when an account had been activated.

- [x] Tests first: `+964 0750 123 4567`, `9640750…`, `00964 0750…` → `+9647501234567`; `501234567` → `+971501234567`;
      `+971 050…` → `+97150…`; `512345` stays refused.
- [x] Tests first for the list: customers without goods, inactive, activated, signed in before and goods handed over
      91 days ago are not in it; an account never used is; the four places; cartons and pieces apart; shared numbers are
      found against ALL customers; `admin` gets 403; without `with_goods` the answer is the one of today.
- [x] Tests first for renewing: refused without `renew`, without `review` and for two ids; with it one new link, the old
      one revoked, `renewed:true` in the log.
- [x] Implement. Goods come from the view `gc_erbil_receipt_lines` and `cargo_loads.status`, with the stage rule of
      `customer-self` (`stage`). Run `node tests/staff-functions.behavior.mjs`. Commit.

### Task 2: One message, shared helpers

**Files:** Modify `gc-staff-customer-onboarding-20261213.js`, `app/messages-staff.js`; Test `tests/portal-invitations.browser.mjs`.

**Produces:** `inviteMessage({name, gc_code, link, expires_at, renewed?})`, `handToWhatsapp(shell, link)`,
`savePhone(customer, value, fresh, open) → {saved:text} | {problem:text} | null`, `takeLink`, `keptLink`, `finder`.

- [x] Test first: the exact text of the message in three languages, with and without a name, and for a renewed link; no emoji.
- [x] Implement; the list of all customers uses the three helpers and its suite passes unchanged otherwise. Commit.

### Task 3: The short list

**Files:** Modify `gc-staff-customer-onboarding-20261213.js/.css`, `app/messages-staff.js`; Create
`tests/customer-accounts.browser.mjs`, added to `scripts/test-warehouse-release.sh`; Modify `tests/portal-invitations.browser.mjs`
(the list of all customers now opens from the short one).

**Produces:** `openAccounts()`, exported on `window.gcCustomerOnboarding`; `[data-gco-open=accounts]`; event
`gc:accounts-changed` on `window` after a link was made (used by Task 4).

- [x] Tests first: the rows and buttons of the table in the spec; one tap makes one link and opens WhatsApp once with the
      right number and text; without a browser gesture the button turns green and the next tap opens it; the five points
      of Review Focus; phone saved in place, then the button; the question for a shared number names it; search finds a
      customer without goods and one who has an account, whose button renews after one question; "هەموو کڕیاران" opens the
      list of today; another signed-in person closes the window; no link in HTML, address or storage.
- [x] Implement, then three languages, two themes, 320/390/1,280 px in the same suite (nothing spills, 44 px). Commit.

### Task 4: Buttons on the customers page, and the home page

**Files:** Modify `gc-staff-customer-onboarding-20261213.js` (`inject`), `staff-os-v5-20261017.js` (`loadOverview`,
`renderOverview`), `app/messages-staff.js`; Test `tests/customer-accounts.browser.mjs`, `tests/staff-console.behavior.mjs`.

- [x] Tests first: customers page shows "هەژمار بۆ کڕیاران" and "هاوردەی ژمارەکان"; the home page of Super Admin shows the
      line with the number of customers with goods and opens the list; zero → no line; a failed or old answer → no
      number and no alarm about 1,027; Admin does not see the line; the number falls after a link was made.
- [x] Implement. Commit.

### Task 4b: The customers page

**Files:** Modify `staff-os-v5-20261017.js` (`renderCustomers`, `customerDetail`, `customerCode`), `gc-staff-customer-onboarding-20261213.js`
(`inject`, `openAccounts(wanted)`, the event after a new link or number), `gc-staff-customer-bridge-20261019.js` (`getCustomer`),
`app/staff-workspace.css`, `gc-staff-mobile-dock-20261016.css`, `staff-os-v5.css`, `app/messages-staff.js`; Create
`tests/customer-directory.browser.mjs`, added to `scripts/test-warehouse-release.sh`.

**Produces:** `[data-customer-bind]` in the customer's window carries `data-code`, `data-name`, `data-email` and `data-phone` for the older
account window; `[data-gco-find]` beside `[data-gco-open=accounts]`; `.gc-more[aria-expanded]` + `.gc-more-tools`; the event
`gc:accounts-changed`, after which the list is read again in place.

- [x] Tests first: place of the search and the first row at 390 px; height of a card; a table from 1,180 px; one coloured
      button; the tools under "زیاتر" on a phone, all visible on a computer; a tap anywhere on a row opens the window; the
      actions of the window for Super Admin, Admin and warehouse staff; the link opens the short list with this customer;
      the temporary password still knows the right customer; delete still asks for the code; the seven spellings of a
      number; search, filter, order, page and place stay after an edit and after a new link; a failed reading keeps the rows;
      three languages, two themes, 320 to 1,600 px. `staff-inbox` passes unchanged.
- [x] The older account window (temporary password): its check box is visible, names and values are apart, the customer's
      name is not translated, and closing it marks the row instead of loading the page again.
- [x] Implement. Commit.

### Task 5: The customer's side

**Files:** Modify `index.html`, `app/portal.js`, `app/portal.css`, `app/messages-portal.js`; Test
`tests/portal-activation.browser.mjs`.

- [x] Tests first: one password field; `#activateCode` is a read-only field with `autocomplete="username"` and the GC
      code, before the password, in the same form; under the sign-in button one line and a WhatsApp button whose text
      carries the code already typed, and none when nothing is typed; three languages; 320 px. The code is found
      however it is typed: `1005`, `gc1005`, `GC 1005` and the digits of a Kurdish keyboard are all `GC-1005`.
- [x] Implement. Commit.

### Task 6: The phone list says what it read

**Files:** Modify `gc-staff-customer-onboarding-20261213.js`, `app/messages-staff.js`; Test `tests/portal-invitations.browser.mjs`.

- [x] Test first: a table pasted from Excel names the column of the code and of the phone under the number of lines,
      each with the first customer as the proof. Plain lines, and a table with two phone columns, claim nothing.
- [x] Implement. Commit.

### Task 7: Prove it

- [x] `npm test`, `npm run test:contracts`, all browser suites in Chromium, the changed ones in WebKit and in Chromium 141 with the CI address.
- [x] Mistakes put in on purpose for each rule above; each must be noticed. (161 in the pages, 34 in the server function.)
- [x] Pictures of each screen looked at; before/after for the owner; draft PR; nothing goes live without the owner's yes.
