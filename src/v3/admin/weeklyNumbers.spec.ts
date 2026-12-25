import { describe, expect, it } from "vitest";
import { STEPS, daysFor, weekRows, weeksCsv, type DailyNumbers } from "./weeklyNumbers";

/** Every day from `from` to `to`, each with numbers of its own, as the API lists them. */
function days(from: string, to: string): DailyNumbers["daily"] {
  const list: DailyNumbers["daily"] = [];
  for (let at = Date.parse(from), n = 1; at <= Date.parse(to); at += 86_400_000, n++)
    list.push({
      day: new Date(at).toISOString().slice(0, 10),
      visit: 100 + n,
      product_view: 50 + n,
      add_to_cart: 10 + n,
      checkout_view: n,
      paid: n % 3,
    });
  return list;
}
const day = (date: string, visit: number) => ({ day: date, visit, product_view: 0, add_to_cart: 0, checkout_view: 0, paid: 0 });

describe("daysFor", () => {
  it("starts on a Monday and ends today", () => {
    expect(daysFor(8, "2026-12-21")).toBe(50); // a Monday: seven whole weeks and one day
    expect(daysFor(8, "2026-12-25")).toBe(54);
    expect(daysFor(8, "2026-12-27")).toBe(56); // a Sunday
  });

  it("never asks for more than the API's 365 days", () => {
    expect(daysFor(52, "2026-12-27")).toBe(364);
  });
});

describe("weekRows", () => {
  it("runs Monday to Sunday, this week first and marked as unfinished", () => {
    const rows = weekRows({ daily: [], countingFrom: null }, 3, "2026-12-25");
    expect(rows.map((r) => [r.from, r.to, r.unfinished])).toEqual([
      ["2026-12-21", "2026-12-27", true],
      ["2026-12-14", "2026-12-20", false],
      ["2026-12-07", "2026-12-13", false],
    ]);
  });

  it("puts a Sunday in the week before the Monday that follows it", () => {
    const daily = [day("2026-12-20", 3), day("2026-12-21", 5)];
    expect(weekRows({ daily, countingFrom: "2026-12-14" }, 2, "2026-12-21").map((r) => r.steps.visit)).toEqual([5, 3]);
  });

  it.each([
    ["a month end", "2026-11-09", "2026-12-04"],
    ["a year end", "2026-12-14", "2027-01-08"],
    ["the clocks going forward in March", "2026-02-23", "2026-03-18"],
    ["the day clocks go back elsewhere in November", "2026-10-19", "2026-11-13"],
  ])("adds up to the daily list across %s", (_, from, today) => {
    const daily = days(from, today);
    const rows = weekRows({ daily, countingFrom: from }, 4, today);
    expect(rows[3].from).toBe(from);
    for (const { key } of STEPS) expect(rows.reduce((sum, r) => sum + r.steps[key]!, 0)).toBe(daily.reduce((sum, d) => sum + d[key], 0));
  });

  it("shows the weeks before counting began as not counted, and a quiet week after it as zero", () => {
    const rows = weekRows({ daily: [day("2026-12-09", 4)], countingFrom: "2026-12-09" }, 4, "2026-12-25");
    expect(rows.map((r) => r.steps.visit)).toEqual([0, 0, 4, null]);
    expect(rows.map((r) => r.steps.paid)).toEqual([0, 0, 0, null]);
    expect(rows.map((r) => r.stepsBegan)).toEqual([null, null, "2026-12-09", null]);
  });

  it("does not call a week short when counting began on its Monday, or before the weeks shown", () => {
    expect(weekRows({ daily: [], countingFrom: "2026-12-21" }, 1, "2026-12-25")[0]).toMatchObject({
      stepsBegan: null,
      steps: { visit: 0 },
    });
    expect(weekRows({ daily: [], countingFrom: "2026-01-05" }, 1, "2026-12-25")[0]).toMatchObject({
      stepsBegan: null,
      steps: { visit: 0 },
    });
  });

  it("shows nothing as counted while nothing was", () => {
    const [row] = weekRows({ daily: [], countingFrom: null, homeClicks: [], homeClicksFrom: null }, 1, "2026-12-25");
    expect(Object.values(row.steps).every((n) => n === null)).toBe(true);
    expect(Object.values(row.clicks!).every((n) => n === null)).toBe(true);
  });

  it("adds up the clicks of each block, and keeps those counted before the other blocks were", () => {
    const rows = weekRows(
      {
        daily: [],
        countingFrom: "2026-12-01",
        homeClicks: [
          { day: "2026-12-10", block: "fresh", count: 2 },
          { day: "2026-12-16", block: "wall", count: 3 },
          { day: "2026-12-20", block: "wall", count: 4 },
          { day: "2026-12-21", block: "wall", count: 5 },
        ],
        homeClicksFrom: "2026-12-16",
      },
      3,
      "2026-12-25",
    );
    expect(rows.map((r) => r.clicks!.wall)).toEqual([5, 7, null]);
    expect(rows.map((r) => r.clicks!.fresh)).toEqual([0, 0, 2]);
    expect(rows.map((r) => r.clicksBegan)).toEqual([null, "2026-12-16", null]);
  });

  it("reads an API that sends neither clicks nor the day counting began", () => {
    const rows = weekRows({ daily: [day("2026-12-16", 4), day("2026-12-22", 6)] }, 3, "2026-12-25");
    expect(rows.map((r) => r.steps.visit)).toEqual([6, 4, null]);
    expect(rows.map((r) => r.clicks)).toEqual([null, null, null]);
  });
});

describe("weeksCsv", () => {
  const daily = [day("2026-12-16", 4), day("2026-12-22", 6)];

  it("has a line per week that says what was not counted", () => {
    const lines = weeksCsv(weekRows({ daily }, 3, "2026-12-25")).split("\n");
    expect(lines).toEqual([
      "Week from,Week to,Note,Visits,Product views,Added to cart,Checkouts opened,Paid orders",
      "2026-12-21,2026-12-27,unfinished week,6,0,0,0,0",
      "2026-12-14,2026-12-20,counting began 2026-12-16,4,0,0,0,0",
      "2026-12-07,2026-12-13,,not counted,not counted,not counted,not counted,not counted",
    ]);
  });

  it("adds a column per home page block when the API sends them, and every line has as many cells as the first", () => {
    const homeClicks = [{ day: "2026-12-22", block: "banner", count: 9 }];
    const csv = weeksCsv(weekRows({ daily, countingFrom: "2026-12-16", homeClicks, homeClicksFrom: "2026-12-22" }, 3, "2026-12-25"));
    const [head, first, ...rest] = csv.split("\n").map((line) => line.split(","));
    expect(head[8]).toBe("Home page clicks: Banner");
    expect(first[2]).toBe("unfinished week; home page clicks began 2026-12-22");
    expect(first[8]).toBe("9");
    expect(rest.map((line) => line[8])).toEqual(["not counted", "not counted"]);
    for (const line of [first, ...rest]) expect(line).toHaveLength(head.length);
  });
});
