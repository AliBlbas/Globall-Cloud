# Phone alerts in one tap, settings on one screen

## Why

A customer wants to hear one thing from us: where is my load. Today:

- **Nobody has phone alerts.** 14 of 15 accounts never saw a button. The alert functions counted a customer
  without a saved setting as switched off, while the rest of the system counts them as on. The page only gave
  them a reason: "first switch on the notices in the portal and save".
- **Nobody hears that a load has left.** The departure is written to the staff log and nowhere else.
- **Cartons that reached Erbil never woke a phone**, because that kind of notice was missing from the list.
- **The settings page offers channels that do not work.** E-mail and SMS never delivered a message, WhatsApp
  has no connection to Meta. Four switches, three of them without effect.
- **The page is seven cards long**, 2,641 pixels on a phone. The phone alerts stand at the very end.

## Approaches

| Way | What it means | Why (not) |
| --- | --- | --- |
| **Phone alerts first, everything else folded** | One card with one button, then one row for each setting | Chosen. The one thing that helps every customer is the first thing they see; the rest stays one tap away |
| Keep the cards, repair the alerts only | Smallest change | The switches that do nothing stay, and the page keeps promising messages that never come |
| Wait for WhatsApp | Customers know it best | It needs a Meta business account that only the owner can open. Phone alerts work today and cost nothing |

## Rules

**One tap.** The card says what the alerts are for and has one button. Under it, in small print: this device,
90 days, stop at any time. Tapping the button is the consent. The browser asks its own question, and the phone
shows a first alert at once, so that the customer sees that it works.

**Everything the customer needs is where they are.** On an iPhone the alerts exist only for sites that stand on
the home screen. There the card shows the three steps instead of a button. If alerts are blocked, or the browser
has none, the card says what to do.

**The offer comes when it matters.** While a load is on its way and the alerts are off, the home page of a phone or
tablet carries one line with the same button, below the loads. It can be closed, and then it does not come back on that
device. A computer gets no offer; its settings have the same card.

**What wakes the phone:** goods received, the load has left, cartons in Erbil, goods weighed, goods delivered,
and changes to a shipment. Payments and answers to requests wait in the portal. The alert on the lock screen
names nobody, no code and no amount. A tap opens the notices.

**A load leaves once.** Every customer with goods in it gets one notice, however many lines they have. If staff
take the departure back, the notice goes too. A failed notice never stops a load. Staff see how many customers
were told. The notice opens the page of that load.

**Settings.** After the card come rows that open in place: my details, my delivery addresses, quiet hours, password.
Each shows what is saved. Quiet hours appear when there is something they can keep quiet. The WhatsApp card appears
when WhatsApp works, or when the customer has agreed to it; starting it switches the channel on by itself. E-mail and
SMS are not shown; what was saved for them stays saved. Notices in the portal that were switched off earlier can be
switched on again with one button; nothing on the page switches them off.

**Nothing jumps.** The card has its place before the answer of the server arrives.

## Data

`gc_push_preferences` and `gc_push_latest` are replaced; no table, column or right changes. `cargo-loads` writes the
notice of the departure. The browser keeps two small notes on the device: until when the alerts are on, and that
the offer was closed.

## Not included

What happened, on the lock screen itself ("your load is in Erbil"): the message would have to be encrypted for each
phone. E-mail and SMS. Alerts for payments. A page for staff with failed messages.
