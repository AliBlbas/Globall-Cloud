# Weighing in Erbil: design

Approved by the owner on 2026-12-24 ("yes, start in this order"), step 2 of 5.

## Why

- Of 15 lines in real loads, 14 have a price per kilo but only 2 have a weight, so almost no goods have an amount.
- To enter one weight, staff open a long window (photos, cartons, stickers, money, edit form), save, close it and
  find the next line.
- A customer is told the weight and price only once per line. If staff save a photo first, or correct a weight,
  the customer never hears about it.

## What the owner approved

One short list per load: type the weight, press one button. The system records the arrival, works out the price and
tells the customer. If the customer has no account, a WhatsApp message is ready. Warehouse staff still see no prices.

## Approaches

| Way | Trade-off |
|---|---|
| **A. A separate list window for the load, opened from the load, a line or a scan (picked)** | One task on one screen, typed weights survive filtering, and nothing below it goes stale |
| B. Weight boxes inside the present table | No extra tap, but the table redraws after every save and is wide on a phone |
| C. Shorten the item window | Still one window per line |

## Rules

- Who: the accounts that may record arrivals today (Erbil warehouse, managers). Loads that are on the way or arrived.
- A line is "left" until it has arrived and has its measure: kilos, or CBM for sea loads (kilos optional there).
- Enter saves and moves to the next line. Kurdish and Arabic digits and a decimal comma are accepted.
- A weight must be more than 0. More than 100 kg per carton, or more than twice or less than half of the origin's
  weight, needs a second press, because the customer is told at once.
- If the line has no price yet, managers see a price box in the same row. Left empty, the server takes the customer's
  own price, then the price list; it never replaces a price by itself. If there is none, the amount stays empty and
  the row offers "set the price". More than 50$ per kilo (1000$ per CBM) also needs a second press.
- The customer gets one notice per line, and another only when the weight, CBM or price really changed.
- After saving, the row shows the weight, the amount (money roles only), whether the customer was told, and WhatsApp
  when there is a phone number. Photos can be added in the same step and removed before saving; a save waits for them.
- From a scan, "weigh" opens this list on that line, with a button straight back to scanning. A line that arrived with
  photos only still counts as not weighed.
- Nothing is lost on an error: the typed weight stays and can be sent again, and the message names the line.

## Not included

Database changes; who may see prices; the scanning itself, the receipt list and delivery; the same photo wait in the
Dubai receive form.
