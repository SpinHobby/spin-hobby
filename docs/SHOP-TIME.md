# Shop time on the website

The shop's clock is Calgary's. `src/shopTime.js` holds the rule (UTC-6 all year since 2026-03-08, whatever time-zone data
the browser has); the server's `docs/SHOP-TIME.md` explains why and holds the same rule. Never format a date or a time
with the browser's own zone (`toLocaleDateString`, `toLocaleTimeString`, `toLocaleString` with date fields, a bare
`Intl.DateTimeFormat`): a shopper in Tokyo, the owner travelling, or a browser with old zone data would see another day.

## How to show one

| What you have | Use | Shows |
| --- | --- | --- |
| A moment, as a date | `dateLabel(iso)` (`src/v3/format.ts`), or `shopDate(iso)` in the admin | Dec 18, 2026 |
| A moment, as a date and time (admin) | `shopWhen(iso)` (`src/v3/admin/shopTime.ts`) | Dec 18, 11:30 p.m. Calgary time |
| A moment, as a time of day (admin) | `shopClockTime(iso)` | 11:30 p.m. Calgary time |
| A plain day (`YYYY-MM-DD`, no zone) | `dayLabel(day)`, `dayWords(day, options)` | Dec 20 |
| Anything else | `formatShopTime(at, options)` (`src/shopTime.js`), adding `SHOP_TIME_LABEL` after a time of day | |
| Today, or a file name's date | `shopDay()` | 2026-12-18 |

A time of day always says "Calgary time" (`SHOP_TIME_LABEL`), never MST, MDT or CST: the zone data disagree on the
abbreviation. A date alone needs no label. `dateLabel` shows a value that has no zone (a plain day, or a wall time such
as `2026-12-01T12:00`) as written, since it is already a day on the shop's calendar. `dateLabel` is `dateWords`,
and `shopWhen`, `shopClockTime` and `dayWords` live in `src/shopTime.js` too (the admin's `src/v3/admin/shopTime.ts`
passes them on), so `scripts/shop-time.test.mjs` (`npm run test:seo`) tests each with an evening moment and a plain day.

## The rule for what staff see

Everything in the admin is shop time: lists, drawers, cards, previews and the names of downloaded files. Two files are
left as they are, and not by choice: `src/v3/admin/Discounts.tsx` (the discount screen, an open pull request: its date
fields still read the browser's own day) and `src/v3/admin/ProductFilters.tsx` (another open pull request; it passes a
local noon to `dateLabel`, which shows it as written, so its labels are right anyway).

## The rule for what a buyer sees

- **A promise or a deadline of the shop is shop time.** Order by, an offer's or a sale's end, an event's day, pickup and
  delivery estimates. Where a time of day is printed, it says "Calgary time".
- **A plain record of something the buyer did** (an order placed, a review written) may stay on the buyer's own clock,
  but the website prints these on the shop's clock too: then the order page, the emails and the packing slip all name
  the same day, and the buyer can quote it to the shop.

| Place | What it shows | Clock |
| --- | --- | --- |
| Product page and cards: "Order by Dec 20" | the order-by day (`dayLabel`) | shop day, as saved |
| Product page and cards: "Last day to order", "Closes in 3 days" | `closingLabel` (`src/v3/storefront/nudges.ts`) | shop time: open until 11:59:59 p.m. Calgary time on the order-by day, as the server closes it |
| The announcement bar's end and countdown | `formatShopTime` + "Calgary time" | shop time |
| Delivery estimates, the Christmas notice | `shopCalendarToday` | shop calendar (the day the order ships from) |
| Events: upcoming or past | `todayISO` (`src/v3/events/dates.ts`) | shop day |
| Rewards: "×2 points until Dec 24", an offer's end, "usable from" | `dateLabel` | shop time |
| Order status page: "Placed", each step (shipped, ready for pickup, cancelled) | `dateLabel` | shop time (a record, kept on the shop's clock) |
| Reviews: the date beside a review | `dateLabel` | shop time (a record) |
| Rewards page: when points were earned, when an app was linked | `dateLabel` | shop time (a record) |
| The copyright year in the footer | the browser's year | the browser's own clock (not a date of the shop) |

## The last day of a pre-order

"Order by Dec 20" means orders are taken until the end of Dec 20 in Calgary. The server's cart check and the database's
product status take an order at 11:59:59 p.m. and refuse one from midnight; the storefront's countdown (`shopDayEndIso`)
counts to 11:59:59 p.m., so for under a second it may say closed while the cart still takes the order. See the server's
`docs/SHOP-TIME.md`.
