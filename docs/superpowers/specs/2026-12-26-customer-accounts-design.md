# Accounts for customers who have goods

Part 4c of the plan the owner approved ("هەژماری کڕیاران و ژمارەکان"). 25 December 2026.

## Why

- 1,042 customers, 15 accounts, 8 of those never used. Five customers have goods in the load system; three of them
  have no account and none of the five was ever sent a link.
- Sending one link takes nine steps today: open the dialog, wait for 1,042 customers, choose a filter, search, tick,
  "review", read, "create", confirm, WhatsApp, "I sent it". Nothing shows who has goods.
- The message is 13 lines long with emojis. The customer then types a password of 12 characters twice, and the
  phone cannot save it with the GC code, because the page has no user name field.
- The sign-in page says in small print that only staff make accounts.

## What the owner sees

**One list first: customers with goods and no working account.** The button "هەژمار بۆ کڕیاران" (customers page) and a
button with a count on the staff home page open it. Each row: GC code, name, phone, what we hold and where
("129 کارتۆن لە هەولێر"), and one button:

| State of the customer | Button |
|---|---|
| no account, or an account never used | ناردنی بەستەر (makes the link and opens WhatsApp with the message) |
| link sent, not used yet | ناردنەوە, with the day the last link was made; the old link stops working |
| no phone number | a phone field and "پاشەکەوت", then the button above |
| number shared with another customer | the same button, after one question that names the number |

- WhatsApp opens in the same tap when the browser allows it. If not, the button turns green ("کردنەوەی WhatsApp") and
  the second tap opens it. Nothing is sent by itself: the owner presses send in WhatsApp.
- The page never says that a message was sent, because it cannot know. After the link is made the row keeps the green
  button and "کۆپی نامە", also after the window was closed and opened again, until the page is reloaded or the person
  signs out. On 25 December 50 links were made at once and not one was opened in the 15 hours after: the list of all
  customers hides its links for good when it is closed.
- The list holds customers with goods that are in our hands or were handed over in the last 90 days.
- "هەموو کڕیاران" opens the list of today: filters, groups of 25, review and consent. Its links stay after closing as
  well, also those that arrive after it was closed, and the ones nobody handed over yet come first when it is opened again.
- A customer who forgot the password: the same list, search, "بەستەری نوێ". Only one customer at a time. The search
  looks through all customers; their list is read once, when the first letter is typed.
- The staff home page shows today a red line "1,027 customers without an account" that can never become zero. For Super
  Admin it counts the customers with goods who have no account and no open link, and opens this list; nobody else sees a
  line they cannot act on.
- Super Admin only, as today.

## The customers page (added 27 December)

Measured after the 17 changes of 26 December, with 1,042 customers on a phone of 390 px: the search stands 1,070 px down,
the first customer at 1,326 px, every card is 390 px high and has a red delete button across it. In the live directory
nobody has a manager, nobody is inactive, nobody has an email address, 5 have a WhatsApp number, 231 a phone number and
65 an account; all of this is written on every card, mostly as "missing".

- Order: title with the numbers and the buttons, search and filters, list. The yellow box "1,013 active customers without
  an account" goes: most of them will never need one, and "هەژمار بۆ کڕیاران" opens those who do.
- One coloured button, "+ کڕیاری نوێ". On a phone "هەژمار بۆ کڕیاران" stands beside it and the rest is under "زیاتر".
  On a computer all of them stay visible.
- A row shows code, name, phone number, loads, what is owed, and a mark for an account or an inactive customer. What
  nobody has is not shown. From 1,180 px the list is a table, below that short cards. The whole row opens the customer.
- Everything that can be done stands in the customer's window: edit, send a link (the short list with this customer), QR
  code; under "زیاتر" the rarer facts, the customer console, the account with a temporary password and delete. Who may do
  what does not change.
- A number is found however it is written: 0750…, 750…, +964 750…, 00964…, also for the Emirates.
- After saving, the list stays as it was: same search, filter, order and page. A new link or number changes its row.
- The pages of the list are turned at its end, where the reader is, and start at the top again.
- The windows that open from this page have its buttons in both themes: one solid main colour, no white boxes in the dark.
- A badge says by its colour whether something is ready (green), waits (amber) or is wrong (red), in both themes. What a customer does not have is plain text, not a badge.
  Only WhatsApp keeps its green.

## The message

Short, no emojis, in the language of the console:

> سڵاو {name}،
> بارەکانت لای Globall Cloud لە مۆبایلەکەتەوە ببینە: لە کوێن، چەند کارتۆنن و حسابەکەت چەندە.
>
> ئەم بەستەرە بکەرەوە و وشەی نهێنیی خۆت دابنێ:
> {link}
>
> کۆدی تۆ: {GC}
> بەستەرەکە تا {day} کار دەکات و تەنها بۆ تۆیە.

## What the customer sees

- Activation: one password field with the eye button. The GC code goes along as the user name, so the phone offers to
  save both and fills them in next time. The rule of 12 characters stays until the owner decides otherwise.
- Sign-in: under the button one clear line, "هەژمارت نییە یان وشەی نهێنیت لەبیرچووە؟", and a WhatsApp button to
  0750 757 7137 with a ready text that carries the GC code already typed, or leaves the name to be written.
- Sign-in finds the code however it is typed. Today `1005`, `gc1005` and the digits of a Kurdish keyboard are refused;
  all 1,042 codes are `GC-` and a number, so a number alone is enough.

## Phone list

Three spellings are read correctly: `+964 0750…` (today saved with a wrong extra 0), `9640750…` and the UAE number
without its 0 (`5xxxxxxxx`), both refused today. An Iraqi mobile with a digit too few or too many is refused; none of
the 231 numbers saved today is like that. A table pasted from Excel says
under the number of lines which column was read as the code and which as the phone, with the first customer as the proof.

## Server (`account-admin`)

- `invites {with_goods:true}` answers only active customers that have goods and no used account. Used = a link was used
  or the account signed in before. Each has `goods: [{place, cartons, pieces}]` with place `dubai`, `china`, `usa` (the
  warehouse the load leaves from), `way`, `erbil` or `delivered`, the same stages as the customer's own page. No names or numbers of others.
  The staff home page reads the same list with `GET ?kind=customer&with_goods=1`, because opening a page must only read.
- `invite {ids:[one], renew:true}` allows a customer who already activated an account; without `renew` it is refused as today.
- Every check of today stays: Super Admin, review of code, phone and last link, shared numbers, 25 per call, activity log.

## Not included

Sending by itself (needs a Meta account), shorter passwords and links by Admin (owner's decision), the menu of 22 sections.
