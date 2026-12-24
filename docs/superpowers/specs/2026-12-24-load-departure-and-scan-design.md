# Load departure and Dubai scanning: design

Approved by the owner on 2026-12-24 ("yes, start in this order"), step 1 of 5.

## Why

- Since 2026-12-21 a Dubai or China load leaves only when every unit has been scanned a second time and
  no line has an open issue. There is no other way out, so loads wait.
- In the continuous Dubai scan the customer is chosen once, but the screen asks "are you sure?" for every
  label whose printed GC code is missing or faint. That was about 7 of 10 parcels, and the answer was
  always the same customer.

## What the owner approved

1. A manager may send a load without the full scan by writing a reason.
2. A sealed sack or carton counts as one scan (already true in `gc_outbound_units`; keep it).
3. The Dubai scan asks once, and stops only when the label shows a different customer.

## Approaches

| Way | Trade-off |
|---|---|
| **A. Keep the full-scan rule, add a separate manager route with a written reason (picked)** | The rule stays for everyone else; each exception has a name, a time, a reason and counts |
| B. Remove the second scan | Fast, but nobody knows what was really loaded |
| C. Let any warehouse account skip | Too easy to skip by habit |

## Rules

**Departure**
- Only `super_admin` and `admin`, checked in the server function and again in the database.
- The reason has 5 to 500 characters. An empty load cannot be sent.
- One row per departure in `gc_loading_departures`: who, when, units scanned, and for this route also
  units expected, units on hold, lines with an open issue, and the reason. Rows are never edited.
- A complete load always takes the normal route, even if a reason was sent.
- Reopening the load starts a new pass, so an old reason never covers a new departure.
- After such a departure staff can still correct lines (counts were not verified). After a full-scan
  departure corrections stay blocked, as today.
- The loading record shows "scanned / expected", the name, the time and the reason.

**Dubai scan**
- One answer covers every missing or faint GC code for the rest of that scan session (one customer).
- Always ask for: another customer's code, several codes, an unknown number, a pre-alert of someone else.
- A label seen before the text reader has loaded is also asked about, because nothing has checked it yet.
- Each parcel received without a readable code keeps an amber note on the camera, a count, and a list the
  operator can open before and after finishing. The server log keeps the reason for each one, as today.

## Not included

Changing the status of any live load; one scan for a whole load; planned departure dates; sticker changes.
