// Tests for src/shopTime.js, the one rule for the shop's clock (Calgary) in the app and the build.
// Run with `npm run test:seo` (Node's own test runner; the website has no other test setup).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SHOP_FIXED_OFFSET_MINUTES,
  dateWords,
  dayWords,
  plainDay,
  SHOP_FIXED_SINCE,
  formatShopTime,
  runtimeOffset,
  shopCalendarToday,
  shopDateTime,
  shopDateTimeToIso,
  shopDay,
  shopDayEndIso,
  shopNextDayStartIso,
  shopDayStartIso,
  shopClockTime,
  shopWallToInstant,
  shopWhen,
} from "../src/shopTime.js";

const H = 3_600_000;
const between = (at, from, to) => at >= Date.parse(from) && at < Date.parse(to);
/** Time-zone data from before Alberta's change (tz 2025b and older): back to UTC-7 every November. */
const stale = (at) =>
  between(at, "2026-03-08T09:00:00Z", "2026-11-01T08:00:00Z") || between(at, "2027-03-14T09:00:00Z", "2027-11-07T08:00:00Z")
    ? -6 * H
    : -7 * H;
/** Current data (tz 2026c and later): UTC-6 from the 2026-03-08 change on. */
const current = (at) => (at >= Date.parse("2026-03-08T09:00:00Z") ? -6 * H : -7 * H);

// Moments and the shop's wall clock at each. The API's src/common/shop-time.spec.ts has the same table: change both together.
const TABLE = [
  ["2026-01-15T12:00:00Z", "2026-01-15 05:00"], // January 2026: still MST, UTC-7
  ["2026-03-08T08:59:00Z", "2026-03-08 01:59"], // a minute before the last change
  ["2026-03-08T09:00:00Z", "2026-03-08 03:00"], // the change: UTC-6 from here on
  ["2026-07-15T12:00:00Z", "2026-07-15 06:00"], // July 2026
  ["2026-11-01T09:30:00Z", "2026-11-01 03:30"], // no change on 2026-11-01
  ["2026-12-19T06:30:00Z", "2026-12-19 00:30"], // December 2026, just after midnight
  ["2026-12-19T05:30:00Z", "2026-12-18 23:30"], // ... and just before
  ["2026-12-25T00:00:00Z", "2026-12-24 18:00"], // an announcement typed to end at 6:00 p.m. on Dec 24
  ["2027-01-15T12:00:00Z", "2027-01-15 06:00"], // a winter after 2026
  ["2027-07-15T12:00:00Z", "2027-07-15 06:00"], // July 2027
];

test("holds the rule the API holds too", () => {
  // The same two values are in the API's src/common/shop-time.ts and checked by its src/common/shop-time.spec.ts. If Alberta
  // changes its clocks again, change both repositories (and both tests) together.
  assert.equal(SHOP_FIXED_SINCE, "2026-03-08T09:00:00Z");
  assert.equal(SHOP_FIXED_OFFSET_MINUTES, -360);
});

for (const [name, runtime] of [
  ["stale time-zone data", stale],
  ["current time-zone data", current],
  ["this runtime's own data", runtimeOffset],
]) {
  test(`reads the shop's wall clock the same with ${name}`, () => {
    for (const [at, wall] of TABLE) {
      const local = wall.replace(" ", "T");
      assert.equal(shopDateTime(at, runtime), local, at);
      assert.equal(shopDay(at, runtime), wall.slice(0, 10), at);
      assert.equal(shopDateTimeToIso(local, runtime), new Date(at).toISOString(), wall);
    }
  });
}

test("a sale typed to start at midnight in December 2026 starts at 06:00 UTC, whichever data the browser has", () => {
  for (const runtime of [stale, current]) {
    assert.equal(shopDateTimeToIso("2026-12-26T00:00", runtime), "2026-12-26T06:00:00.000Z");
    assert.equal(shopWallToInstant(2026, 12, 20, 0, 0, runtime).toISOString(), "2026-12-20T06:00:00.000Z");
  }
  assert.equal(shopDateTimeToIso(""), null);
  assert.equal(shopDateTimeToIso("tomorrow"), null);
});

test("a typed day starts at the shop's midnight and ends at its 23:59:59, whichever data the browser has", () => {
  for (const runtime of [stale, current, runtimeOffset]) {
    assert.equal(shopDayStartIso("2026-12-01", runtime), "2026-12-01T06:00:00.000Z");
    assert.equal(shopDayEndIso("2026-12-24", runtime), "2026-12-25T05:59:59.000Z"); // a banner ad's last day
    assert.equal(shopDayStartIso("2026-01-15", runtime), "2026-01-15T07:00:00.000Z"); // before the change: UTC-7
    assert.equal(shopDayEndIso("2027-07-15", runtime), "2027-07-16T05:59:59.000Z");
    assert.equal(shopDay(shopDayEndIso("2026-12-24", runtime), runtime), "2026-12-24");
    assert.equal(shopDay(shopDayStartIso("2026-12-24", runtime), runtime), "2026-12-24");
  }
  assert.equal(shopDayStartIso(""), null);
  assert.equal(shopDayEndIso("soon"), null);
});

test("formats in words on the shop clock and never prints a zone abbreviation", () => {
  assert.equal(formatShopTime("2026-12-19T05:30:00Z", { month: "short", day: "numeric", year: "numeric" }), "Dec 18, 2026");
  const words = formatShopTime("2026-12-25T00:00:00Z", { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  assert.match(words, /^6:00\sp\.m\.$/);
});

test("today on the shop's calendar, as a local noon for day counting", () => {
  const d = shopCalendarToday(Date.parse("2026-12-19T05:30:00Z")); // 23:30 on Dec 18 in Calgary
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()], [2026, 11, 18, 12]);
});

test("a pre-order's order-by day, as the API sends it, ends at midnight that night in Calgary, as the server closes it", () => {
  // "order by Dec 20" is saved as 00:00 UTC on Dec 20 (6 p.m. on Dec 19 in Calgary); the storefront's countdown reads its day part
  for (const runtime of [stale, current, runtimeOffset]) {
    assert.equal(shopNextDayStartIso("2026-12-20T00:00:00.000Z", runtime), "2026-12-21T06:00:00.000Z");
    assert.equal(shopNextDayStartIso("2026-12-31", runtime), "2027-01-01T06:00:00.000Z"); // over the end of a month and a year
    assert.equal(shopNextDayStartIso("2026-01-15", runtime), "2026-01-16T07:00:00.000Z"); // before the change: UTC-7
  }
  assert.equal(shopNextDayStartIso(null), null);
  assert.equal(shopNextDayStartIso("soon"), null);
});

// The admin's dates (src/v3/admin/shopTime.ts) and dateLabel/shortDate (src/v3/format.ts: the buyer's order page, reviews, admin lists).
test("an evening moment in Calgary is told on the shop's day and clock, saying Calgary time", () => {
  // 11:30 p.m. on Dec 18 in Calgary is already Dec 19 in UTC, in Toronto and in Tokyo
  const evening = "2026-12-19T05:30:00Z";
  assert.equal(dateWords(evening, { year: "numeric", month: "short", day: "numeric" }), "Dec 18, 2026");
  assert.match(shopWhen(evening), /^Dec 18, 11:30\sp\.m\. Calgary time$/);
  assert.match(shopClockTime(Date.parse(evening)), /^11:30\sp\.m\. Calgary time$/);
  assert.equal(dateWords("2026-12-19T06:00:00.000Z", { month: "short", day: "numeric" }), "Dec 19"); // midnight in Calgary
  assert.equal(dateWords("2026-12-19T05:59:59-00:00", { month: "short", day: "numeric" }), "Dec 18");
});

test("a value with no zone is a day on the shop's calendar, shown as written whatever the clock", () => {
  assert.equal(plainDay("2026-12-14"), "2026-12-14");
  assert.equal(plainDay("2026-12-14T00:00"), "2026-12-14");
  assert.equal(plainDay("2026-12-14 23:30:00.5"), "2026-12-14");
  for (const exact of ["2026-12-14T00:00:00Z", "2026-12-14T00:00:00.000Z", "2026-12-14T00:00-06:00", "Dec 14", "", null, undefined])
    assert.equal(plainDay(exact), null, String(exact));
  // a plain day is not moved back a day by the shop's UTC-6, as an exact midnight UTC would be
  assert.equal(dateWords("2026-12-14", { year: "numeric", month: "short", day: "numeric" }), "Dec 14, 2026");
  assert.equal(dateWords("2026-12-14T00:00", { month: "short", day: "numeric" }), "Dec 14");
  assert.equal(dateWords("2026-12-14T00:00:00Z", { month: "short", day: "numeric" }), "Dec 13");
  assert.equal(dayWords("2026-12-14", { month: "short", day: "numeric" }), "Dec 14");
  assert.equal(dayWords("2027-01-04", { month: "short" }), "Jan");
  assert.equal(dayWords("not a day", { month: "short" }), "not a day");
  assert.equal(dateWords("", { month: "short" }), null);
  assert.equal(dateWords("soon", { month: "short" }), null);
});
