import { describe, expect, it } from "vitest";
import { MIN_CARTS, MIN_VISITS, perHundredVisits, tooSmall, type VersionRow } from "./trafficNumbers";

const row = (version: "a" | "b", visits: number, addToCarts: number): VersionRow => ({
  version,
  visits,
  productViews: 0,
  addToCarts,
  checkouts: 0,
});

describe("tooSmall", () => {
  it("is over only when both versions have enough visits and adds to cart", () => {
    const enough = row("a", MIN_VISITS, MIN_CARTS);
    expect(tooSmall([enough, row("b", MIN_VISITS, MIN_CARTS)])).toBe(false);
    expect(tooSmall([enough, row("b", MIN_VISITS - 1, MIN_CARTS)])).toBe(true);
    expect(tooSmall([row("a", MIN_VISITS, MIN_CARTS - 1), row("b", MIN_VISITS, MIN_CARTS)])).toBe(true);
    expect(tooSmall([row("a", 0, 0), row("b", 0, 0)])).toBe(true);
  });
});

describe("perHundredVisits", () => {
  it("gives a rate, and none before the first visit", () => {
    expect(perHundredVisits(3, 40)).toBe("7.5");
    expect(perHundredVisits(0, 40)).toBe("0.0");
    expect(perHundredVisits(90, 40)).toBe("225.0"); // several product views in one visit
    expect(perHundredVisits(2, 0)).toBeNull();
  });
});
