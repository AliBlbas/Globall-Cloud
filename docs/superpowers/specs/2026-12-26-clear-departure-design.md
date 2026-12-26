# A load leaves in clear steps

## Why

On 25 December the owner sent a load from a phone. The window "Verify loading" got ten taps in four seconds
on "Left" and "Refresh". The button that sends the load lay below the screen, was grey, and nothing said why.
The way for a manager was a small underlined text at the very end; a few letters were typed there to get past it.
The page of the load showed ten to twelve buttons of the same weight and eight boxes with numbers before the first goods.
After the last weighed line nothing said that the work was done, and that line was saved a second time.
A load was opened with a number that already existed; the answer was a short message and a dead end.

## Goals

- Staff see at every moment what is left and which button comes next, without scrolling, on a phone of 320 px too.
- A manager sends a load that is not fully scanned in three taps, with a true reason.
- Everything that could be done before can still be done.

## Not goals

- The rule of the server stays: a load leaves when every carton is scanned, or a super admin or an admin gives a reason.
  Name, time, reason and the number of cartons that were not scanned stay in the record. No change of the server or the database.
- No new load numbers, no moving of cartons to another load.

## Approaches

1. **One button at the foot of the window that always says what it needs** (chosen). It works for both ways: fully scanned, or with a reason.
2. Two buttons beside each other, "Send" and "Send with a reason". One of them would be grey most of the time, which is the confusion of today.
3. A wizard (scan, check, send). More taps for the normal way, where everything is scanned.

## The window "Check and send to Erbil"

- The button on the page of a load that is still open in Dubai or China is called **پشکنین و ناردن بۆ هەولێر**. After the load left it stays **تۆماری بارکردن**.
- The foot of the window stays on the screen: one line and one button, **ناردن بۆ هەولێر**.
  - Something is left: "36 کارتۆن ماوە سکان بکرێت", and when there are any: "2 ڕیز پێویستی بە چارەسەرە", "1 کارتۆن ڕاگیراوە".
  - Everything is scanned: "هەموو کارتۆنەکان بارکران. بارەکە ئامادەی ناردنە."
  - No goods: "هیچ کاڵایەک لەم بارەدا نییە." and the button is off.
- Warehouse staff can press the button when everything is scanned. Before that a second line says that a manager can send the load without the scans.
- A super admin or an admin can always press it when the load has goods. When something is left, the window shows the page of the reason instead of the scanning:
  how many cartons are not scanned, three ready reasons and "another reason" with a field, **ناردنی بار بۆ هەولێر** and **گەڕانەوە بۆ سکان**.
  Nothing is chosen beforehand. Scanning is off while this page is open.
  Ready reasons: the load has already left; every carton is loaded but not scanned; some barcodes cannot be read.
  A ready reason is shown in the language of the reader; own words are never translated.
- The tabs carry their numbers: "سکان نەکراو 36", "بارکراو 20". "پێویستی بە چارەسەرە" is shown only when there is something in it.
- The line with three zeros under the bar is gone.

## The page of one load

- One coloured button: the work of the moment. For an open load the continuous camera (or the receive form where there is no camera).
- On a phone (up to 900 px, as on the list of loads) the rest folds under **زیاتر**: costs and profit, arrival time, freight cost, Excel, the loading record,
  going back a step, the requests of Erbil, open work. On a computer everything stays visible.
- On a phone the four small numbers (customers, lines, cartons, pieces) stand in one row.

## Weighing in Erbil

- When the last line is saved, the foot of the window says "هەموو کاڵاکان کێشراون." with the button **داخستن**. It goes away when a line is opened again.

## A load number that is already used

- The form for a new load says so while the number is typed and offers "کردنەوەی بار 53". The server stays the judge: when it answers that the number exists, the form shows the same.

## Tests

`outbound-loading`, `loading-network`, `cargo-responsive`, `erbil-weigh`; three languages, dark and light, 320 / 390 / 1,280 px.
