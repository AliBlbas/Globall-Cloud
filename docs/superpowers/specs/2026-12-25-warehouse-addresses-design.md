# Warehouse addresses for customers

## Why

A customer who shops at SHEIN has to type the Dubai warehouse into an address
form with eleven fields. Today they get a picture on WhatsApp and copy it by
hand. One wrong or missing GC code and the parcel arrives without an owner.

The portal shows no warehouse address at all. The database still holds the old
Dubai address in Deira; the warehouse has moved to Al Qusais.

## What the owner gave

- The guide picture for the SHEIN form (Dubai), field by field.
- The branch details of Dubai and Erbil: address, map, phones, and the opening
  hours of Dubai. Those of Erbil have stood on the front page since 22 December.
- The text for sellers in China, by air. The owner confirmed the unit "B 212".

Not given yet: which of two slips is the warehouse for China by sea, and the
address in the USA.

## Approaches

| Way | What it means | Why (not) |
| --- | --- | --- |
| **Rows in the database, shown by the portal** | The existing customer-facing table gets the fields in form order | Chosen. A new address is one row, not a new release, and staff tools can use the same row later |
| Text in the portal's code | Quickest | Every change of address needs a release, and the database would still hold another address |
| The guide picture on a page | Nothing to build | Nothing can be copied, and the customer's own code is not in it |

## Rules

**The page.** "ناونیشانی کۆگاکان" has its own address (`#address`, or
`#address/<place>` for one warehouse) and is opened from two places: the card on
the home page with the customer's GC code, and "new load". The menu keeps its
six items.

**Places.** One button for each warehouse: Dubai first, China by air, China by
sea, USA, and Erbil for collecting. The page shows the chosen one only.

**Lines to copy.** The lines stand in the order of the form and carry the words
of the form ("First Name") beside the customer's language. The customer's own
code and name are already filled in. One tap on a line copies its value; the
line keeps a check mark, so that somebody who changes between two apps sees
where they were. One button copies everything.

**China** is copied as one text for the seller. It ends with the request the
warehouse needs from every seller: what the goods are, how many, and whether
there is a battery, liquid or cream inside.

**Nothing unconfirmed.** A place without confirmed lines says "write to us
before you buy" and leads to the staff. The same is shown to an account without
a GC code. An address that may be wrong costs a customer their goods.

**After buying.** Under the lines stands the next step: register the tracking
number.

**Erbil** shows the address, the hours, the map and the phones. When the hours
are not known it asks the customer to call before coming. The front page leads
to the same place on the map.

**When reading fails** the page says so and offers to try again. An address that
is already on the screen stays there when a later reading fails.

## Data

`gc_warehouse_addresses` gets five columns: `fields` (the lines, in order, with
`{code}` and `{name}` where the customer's own go), `supplier_note`, `phones`,
`map_url` (https only) and `closed_days`. Customers read active rows directly,
as the existing rule already allows; there is no change to a server function.

Because customers will now send goods to whatever this table says, only an
administrator may change it. Until now every warehouse and delivery role could,
and no screen used that.

The Dubai address is corrected in both tables that hold it.

## Not included

A form in the Staff Console to edit addresses, the address and phones on the
public pages, and the address printed on invoices, which the owner confirmed as
it is.
