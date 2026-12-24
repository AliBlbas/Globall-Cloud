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
way, Erbil, with you. Shipments entered by staff and warehouse receipts that
belong to no shipment are cards of the same shape in the same list.

- The place of a load is the place of what the customer still waits for. It is
  "delivered" only when everything in it is delivered.
- Arrival of the load, scanning of the cartons and weighing stay three separate
  facts: "part of your goods has arrived", "waiting for checking" and "ready"
  are said as before, never guessed.
- A card has a button only when the customer has something to choose. Those
  cards come first.

**My loads.** Four counters that are also the filter: all (what is not
delivered yet), in the warehouse, on the way, in Erbil. Delivered loads follow
under their own heading. The search field appears from nine cards on and finds
load numbers, goods, tracking numbers and places in any keyboard's digits.

**One load** is a page with its own address, so the phone's back button returns
to the same place in the list. It shows the card, the choice, and carton,
piece, weight and price; then rows for photos, receipt code, history, invoice
and a problem. A load with several kinds of goods lists each kind as one row
that opens. If the load is gone, the page says so.

**Home.** Name and GC code to copy, the loads that need a choice first (two
cards in all), the number of all loads, and what is owed. Invoices and the
account for loads are two accounts: they are shown as two lines, never added.
On a computer a second column has shortcuts.

**New load.** Tracking numbers first, then the request, the price calculator
and the customer's requests.

**Money.** Documents and proofs of delivery are at the end of the page, only
when there are any.

**Unchanged.** What the server sends and accepts, the choice form and its
rules, receipt codes, reports, payments, PDF files, sign-in. No detail is read
before a tap. A form that is open survives a refresh and a change of language,
and closes when its load or account goes away.

Every page works in Sorani, Arabic and English, by day and by night, from 320
pixels up, with English digits.

## Not included

Correct warehouse addresses, WhatsApp, account invitations (step 4), online
payment (step 5), and the staff screens.
