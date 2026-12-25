# Public pages: days, addresses and phones in three languages

## Why

Somebody who opens a link from WhatsApp or finds us in a search has three
questions: how many days does it take, where do I send my goods, and how do I
start. The six public pages answer none of them. They hold general text, in
Sorani only, and their dark header fills a quarter of a phone. Visitors who read
Arabic or English do not even see the links.

The staff answer the same questions by hand, one message at a time.

## What we know

| Route | Way | Days | Where the number comes from |
| --- | --- | --- | --- |
| Dubai | land | 6–10 | the owner, 24 December |
| Dubai | air | 3–5 | the price table |
| China | air | 7–10 | the price table |
| China | sea | about 60 | the price table |
| USA | air | 10–15 | the price table |

The Dubai warehouse and the Erbil office: address, map, phones and hours, as the
owner sent them on 24 December. Not given yet: the address in the USA, and which
of two slips is the warehouse for China by sea.

## Approaches

| Way | What it means | Why (not) |
| --- | --- | --- |
| **One generator at build time** | One file with the facts, one with the words, one that writes the pages | Chosen. A new phone number is changed once, for eighteen pages. The pages stay plain HTML: fast, and complete for search engines and without JavaScript |
| Eighteen pages by hand | Quickest to start | The same number would stand in eighteen places, and one of them would stay wrong |
| One page, translated in the browser | No new addresses | Search engines and shared links would only ever show Sorani |

## Rules

**Same addresses.** The six existing addresses stay and stay Sorani. Arabic
lives under `/ar/`, English under `/en/`. `/ar/` and `/en/` lead to the overview.

**The answer comes first.** On a phone the days of a route stand on the first
screen. Then come, in this order: how it works, in four steps; the warehouse;
what to know before sending; the office in Erbil.

**Two actions, always in reach.** WhatsApp and sign-in stay at the bottom of the
phone's screen. The WhatsApp message is already begun and names the route.

**Nothing unconfirmed.** China: the address carries the customer's own code, so
the page leads to the account. China by sea and the USA: "ask us first". The days
are called approximate and count from the day the load leaves.

**No prices.** Whether visitors may see prices is the owner's decision.

**The approved look.** The colours of the customer pages, by day and by night as
the device is set. No pictures and no emojis, only the portal's line icons. One
word for a load: "بار".

**The language goes along.** Somebody who reads Arabic and taps "sign in" gets
the sign-in page in Arabic.

**The front page** shows the links in every language. Its "About" part becomes
what people look for: days, the Dubai warehouse, the Erbil office, WhatsApp,
payment and restricted goods. The general sentences about the portal go away, and
so does the note that official information is missing: it is no longer missing.

## Not included

Prices, a form for staff to edit these facts, and structured data for search
engines (it would need a script inside the page).
