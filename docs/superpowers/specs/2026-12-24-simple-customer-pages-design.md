# Simpler customer pages

## Why

The customer portal had ten menu items. The same goods were shown on three of
them ("بارەکانم", "کاڵاکانم لە بار", "کۆگا و پسوولە"), each with its own counters,
filters and search. A customer with one box in Erbil met six stages, two status
badges and nine numbers before the one thing they had to do: choose how to
receive it.

A customer opens the portal with one of four questions: where is my load, what
do I have to do, how much do I owe, how do I announce a new load. Each question
gets one place.

## What the owner approved

Four pictures for the phone (menu, home, loads, one load), the same at night,
and one for the computer. The colours are the ones already live. Every place is
named exactly ("لە کۆگای دوبەی", "گەیشتە هەولێر"), goods and loads have one word
("بار"), and there are no illustrations, no border or customs stops and no name
of a vehicle.

## Approaches

| Way | What it means | Why (not) |
| --- | --- | --- |
| **Rework the views in the portal** | Same page, same data, fewer views; one card and one load page for all goods | Chosen. No server change, every link in old messages keeps working |
| A second, "simple" portal beside the present one | The customer picks a mode | Two portals to test and keep equal, and one more choice for the customer |
| Hide menu items only | Quick | The three lists of the same goods and the long pages stay |

## Rules

**Menu.** Home, my loads, new load, payments and invoices, messages, settings.
Notices are behind the bell. The bottom bar on a phone has home, my loads, new
load, money and "more". Addresses of the removed pages (`#cargo`, `#warehouse`,
`#documents`) and every older one open the page that now holds their content.

**One card per load.** Goods of one load are one card: the goods' names, the
load number and cartons, the place, its date, and four steps: origin, on the
way, Erbil, with you. Shipments entered by staff are cards of the same shape in
the same list. Warehouse receipts that belong to no shipment come last, under
their own heading; they are not counted and have no steps, because a receipt
says only that the warehouse took the goods in.

- The place of a load is the place of what the customer still waits for. While
  something is still to come, the card names only that. The load is "delivered"
  only when everything in it is delivered.
- Goods have arrived in Erbil when Erbil recorded it: by weighing them, or by
  scanning every carton. Goods packed together in a sealed carton count once
  that carton is scanned. Until then a load that has arrived is "waiting for
  checking", and a load that is partly recorded says "part of your goods has
  arrived". Nothing is guessed.
- A card has a button only when the customer has something to choose. Those
  cards come first.

**My loads.** Four counters that are also the filter: all (what is not
delivered yet), in the warehouse, on the way, in Erbil. Delivered loads follow
under their own heading. The search field appears from nine cards on and finds
load numbers, goods, tracking numbers and places in any keyboard's digits. The
filter and the search stay when the customer comes back from a load. Opened
from any other page, the list shows every load again.

**One load** is a page with its own address, so the phone's back button returns
to the same card in the list, also when the list grew meanwhile. It shows the
card, the choice, and carton, piece, weight and price; then rows for photos,
receipt code, history, invoice and a problem. A load with several kinds of
goods lists each kind as one row that opens. If the load is gone, the page says
so. The address is only looked up in what the server sent for this account, and
a link opened before signing in waits for the sign-in.

**Home.** Name and GC code to copy, the loads that need a choice first (two
cards in all), the number of all loads, and what is owed. Invoices and the
account for loads are two accounts: they are shown as two lines, never added.
When nothing is owed, or goods have no price yet, the card says that in words
instead of showing a zero. On a computer a second column has shortcuts.

**New load.** Tracking numbers first, then the request, the price calculator
and the customer's requests.

**Money.** The page starts with what is owed. Documents and proofs of delivery
are at its end, only when there are any.

**Unchanged.** What the server sends and accepts, the choice form and its
rules, receipt codes, reports, payments, PDF files, sign-in. No detail is read
before a tap. A form that is open survives a refresh and a change of language,
and closes when its load or account goes away.

Every page works in Sorani, Arabic and English, by day and by night, from 320
pixels up, with English digits.

## Not included

Correct warehouse addresses, WhatsApp, account invitations (step 4), online
payment (step 5), and the staff screens.
