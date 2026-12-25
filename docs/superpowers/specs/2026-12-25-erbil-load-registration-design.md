# Registering a load in Erbil: design

Asked for by the owner on 2026-12-25: "In Erbil it must be possible to register a new load when Dubai could not, for
whatever reason, or when something happens: where it came from, the goods of which days of the month it holds, the
weight and everything else." Right after: "Super Admin and Admin, go on."

## Why

- A load starts in the origin warehouse today. If Dubai did not register it, the goods stand in Erbil without a load,
  without cartons and without an amount, and the customer sees nothing.
- The only way around it is to act as the Dubai warehouse: open a load, receive every line, print stickers, scan each
  one for the departure (or write a reason), then record the arrival, scan again and weigh.
- A carton that Dubai forgot cannot be added to a load that left Dubai fully checked.

## Approaches

| Way | Trade-off |
|---|---|
| **A. Register the load as arrived, then its goods customer by customer, in Erbil (picked)** | One form for the load, one for the goods; each save is complete (line, cartons, weight, price, notice). Needs a small database change |
| B. A shortcut through the present Dubai steps | No database change, but it would write a receiving and a departure in Dubai that never happened |
| C. Import an Excel list | Fast for a long list, but needs a fixed format; can be added later on top of A |

## Rules

**Who.** Only Super Admin and Admin, checked by the server for every request and again in the database. Nobody else
sees the buttons. Every action is in the activity log.

**The load.** Where it came from (the routes the company works with), number, day of arrival, days of the month the
goods are from (any number of days), total cartons and weight (CBM for sea), departure day and a note.
- Only the origin and the arrival day (today unless changed, never later) are required. The number is suggested.
- It is stored as arrived and marked "registered in Erbil". No Dubai receiving, loading scan or departure is made up.
- A number that is already used is refused, with a button that opens that load.
- These facts can be corrected until the load is closed. An empty load registered by mistake can be deleted; one with
  goods, costs or requests cannot.

**The goods.** One customer and type at a time: GC code (or a name), type, cartons, pieces, weight or CBM, price,
goods days, photos.
- One save makes the line and one sticker code per carton, already counted as received in Erbil, so nothing shows as
  missing. Stickers can be printed. At most 999 cartons per save.
- With a weight the line is finished: price (typed, else the customer's own, else the list), amount, and the same
  notice and WhatsApp text as weighing. Without one it waits in "weigh the goods" and the customer hears of the cartons.
- An unusual weight or price needs a second press, by the limits of the weighing list.
- The same customer and type already on the load: nothing is saved; staff see that line and can add to it. A weighed
  line needs the weight of the addition. A line not weighed yet takes none, because it is weighed as a whole. Goods
  that are delivered or on a delivery are never changed; the form then asks for another type name.
- Pressing save again after a lost answer never makes a second line.
- While typing, staff see how many of the declared cartons and kilos are registered.
- The same form opens from any arrived load, for goods the origin did not register.

**A checked departure stays protected.** Lines from the origin on a fully checked load still cannot change. Only goods
registered in Erbil can be added, corrected or removed there, and the count of the departure stays as it was.

**What customers see.** The line in their loads with the days, cartons, weight, price and photos, as usual. "Received
at origin" is shown only when a goods day is known.

## Not included

Excel lists; scanning courier labels into these lines; loads still on the way or still open in the origin (a manager
sends them with a reason, as today); any change for other roles.
