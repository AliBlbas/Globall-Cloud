# Labels never change the number of cartons

## Why
In the first real use, staff printed stickers as name tags for boxes that already had a courier
barcode. Every print registers new carton codes, so a customer with 25 parcels was shown with 50
cartons. The loading check, the Erbil receipt, the customer page and the store list all count codes,
so all of them were wrong. Four lines of one load are affected.

The same mistake can happen in the receive form of the origin: a parcel with a courier number and the
box "a sticker for each carton" gets two codes.

Two smaller faults were found in the same data:

- a delivery that a manager takes back leaves its cartons "delivered", so the goods vanish from the
  Erbil store list and from the customer's page;
- the save button of a goods line can be pressed twice.

And the owner prints from an iPhone. Safari's own print engine shows what comes out there today: on label paper
every sticker takes two sheets, the second one empty; on A4 both columns are cut at the outer edge and the last row
is split between two pages. On A4 a long customer name also ends up under the barcode, in every browser.

## Goals
1. Printing never adds a carton. A new code is made only for a carton that has none.
2. Staff can print the customer's name for boxes that have their own barcode, as many as they want,
   in one step.
3. Codes made by mistake can be removed with one button, by the people who may edit the line.
4. A carton never gets a second code when it is received.
5. A delivery taken back puts the cartons back into the store.
6. Every label comes out whole, from an iPhone too: one sheet of label paper each, eight on one A4 page.

Not included: changes to the database, to the warning rules of the reports, and the delivery label for other
cities (a separate piece of work).

## Approaches considered
- **Name labels without a code (chosen).** The page prints them by itself; the server is not asked,
  so nothing can be counted. A person cannot match 25 labels to 25 parcels, therefore the label
  carries no barcode, and the note says that the parcel's own barcode is the one to scan.
- *A table of second labels for one carton.* Scanning either code would work, but every place that
  counts codes would have to learn about it, and a camera that sees both codes on one box counts two.
- *Print the parcel's courier number again.* Right when one parcel is in the hand (used in the receive
  form, see below), wrong for a pile of 25.

## Design

### The goods page
The card "Stickers" shows only what applies to the line:

- **Codes too many** (more codes than cartons and pieces, nothing packed): one sentence with both
  numbers and one button "Remove the N extra stickers". A question comes first, because the removed
  codes stop working. When the goods really are more, the text points to the edit form.
- **Stickers already made**: as today, with preview and "print again"; printing again uses the same codes.
- **Cartons without a code**: "N cartons have no code", the number N filled in, one button "make and
  print". More than N is refused with a sentence that says why.
- **Name labels**: one button. It opens a small panel with a preview, "how many labels", the paper
  size and "print". The number starts with the cartons when several were counted, otherwise with the
  parcels that have their own barcode. Nothing is sent to the server.

Who sees what: new codes as today (rate managers and the staff of the origin). Removing: managers until
the load is closed, staff of the origin only while the load is receiving. Name labels: everyone who
handles goods (origin, Erbil, managers). Nothing for drivers and finance.

### The name label
Same paper sizes and the same frame as the sticker, but the customer's code (or name) is much larger,
because there is no barcode: brand and "n / N" on top, code, name, route and load, goods type and day.

### On paper
Safari does not know the size in `@page`. It lays the page out 1.25 times as wide as the paper is in points,
shrinks what is wider until it fits, and splits at the height of the paper; it prints its own date and address
above and below. A millimetre in the style is therefore not a millimetre on paper. So:

- the sheet has a fixed width (99.5 mm; 199 mm for the two columns of A4) and nothing around it is clipped: Safari
  shrinks the whole sheet to the paper, other browsers print it in its true size;
- a row of labels is never split; no box is as high as the page; there is no empty space that could need a page;
- the heights leave room for Safari's own lines: 138 mm on 100×150, 93 mm on 100×100, 66 mm on A4 (4 rows). If a printer
  leaves even less room, a whole row moves to the next page;
- the labels touch each other on A4, so one cut separates two of them;
- an iPhone reports the end of printing while its print window is still open, and draws the page again when the paper
  or the number of copies is changed there. The sheet therefore stays in the page, unseen, until the page is touched.

### The other things staff print
Safari's engine showed the same kind of faults elsewhere. The look and the address of the invoice stay as they are.

- **Finance invoice.** Its window carried a script of its own, which the site's rules do not allow, so nothing was printed by
  itself. The page that opens the window now starts the printing: once, when the logo is there, after 3 seconds at the latest.
  A box as high as the paper (297 mm) gave an empty second sheet. Safari prints no colour behind the page, so a shadow of the
  invoice, which takes no room, fills the sheet of the dark and gold looks.
- **Cargo account, load list, management report.** The sheet stays until the page is touched; two quick taps print once.
- **Delivery label for another city** (on the site since 26 December). It left the page as soon as the phone reported the end of
  printing, so an iPhone could print the dashboard instead. It now stays until the page is touched. Its look is unchanged.
- **Customer code.** Only the codes are printed, not the page behind the window. The QR code is drawn as lines (SVG): a canvas
  came out as a black square.
- **Pictures.** `content-visibility:auto` lets a browser skip pictures that are off the screen. Safari skipped them on paper
  too, so the account had no logo; on paper every picture is visible.
- **Receipts and labels of the receiving list.** Safari knows no named pages and takes the first `@page` rule for every paper:
  a 100×150 label was laid out with the margins of A4 and used two sheets. Each window now has one rule, that of its paper. The
  A4 receipt fits on one sheet (it needed two in every browser). Labels beside each other stand in lines of text, because Safari
  cuts the rows of a grid in two.

### The server (`cargo-loads`)
- `view=item` also answers `labels: { room, extra }`.
  - `room`: cartons still without a code. With cartons counted (or parcels packed) it is
    `expected - registered`; for loose pieces it is `max(1, pieces) - registered`; never below 0.
  - `extra`: `registered - (boxes + pieces)`, only when nothing is packed, never more than the stickers
    that nobody scanned, packed or delivered.
- `stickers {item_id, count}`: 409 `labels_full` with `room` when `count > room`.
- `remove_stickers {item_id, count}`: `count` must equal the present `extra`, otherwise 409
  `labels_changed`. Removes the newest stickers that are not scanned, not packed and not delivered.
  Audited as `cargo.stickers_removed` with the codes, so that a label found later can still be explained.
- `receive` with `stickers` and a courier number: the first carton keeps its courier number. The set to
  print starts with a sticker that repeats that number; only the other cartons get new codes.
- `update_item {delivered:false}`: the loose cartons of the line are freed first, then the line, and the
  customer's notice of the delivery is removed. `delivered:true` marks the loose cartons too. Packed
  cartons are kept in step by the database already.

### Errors
A request answered late or twice changes nothing it should not: `labels_changed` and `labels_full` are
checked against the present numbers, and the buttons are locked while a request is on its way.

## Texts
Three languages, plain words, no emojis on this card, English digits.

## Tests
Server behaviour tests for each rule and each role; a browser suite for the card and the printed sheet
in three languages, both themes, 320 to 1280 px; the sheet at the widths and heights Safari uses for 19 papers and
margins, in both engines, and as a PDF of Chromium; `tests/staff-printing.browser.mjs` for the other prints; `tests/carton-labels.sql` sends the same statements to the
real tables and triggers (PostgreSQL 17). A load that left after a full check keeps its numbers: the database
refuses the removal there, and the page says why.
