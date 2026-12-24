import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closingLabel, daysToOrderBy } from "./nudges";

// "Order by Dec 20" as the API sends it. The API takes orders until midnight that night in Calgary: 06:00 UTC on Dec 21.
const DEC_20 = "2026-12-20T00:00:00.000Z";

describe("daysToOrderBy", () => {
  it.each([
    ["the first moment of the last day", "2026-12-20T06:00:00.000Z", 0],
    ["11:59:59.500 p.m. on the last day", "2026-12-21T05:59:59.500Z", 0],
    ["midnight at its end", "2026-12-21T06:00:00.000Z", null],
    ["the last moment of the day before", "2026-12-20T05:59:59.999Z", 1],
    ["three days before", "2026-12-17T18:00:00.000Z", 3],
  ])("%s", (_when, now, days) => {
    expect(daysToOrderBy(DEC_20, new Date(now))).toBe(days);
  });

  it("is null without a day that can be read", () => {
    expect(daysToOrderBy(null)).toBeNull();
    expect(daysToOrderBy("soon")).toBeNull();
  });
});

describe("closingLabel", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("counts down to the shop's midnight, then says nothing", () => {
    vi.setSystemTime("2026-12-18T18:00:00Z");
    expect(closingLabel(DEC_20)).toBe("Closes in 2 days");
    vi.setSystemTime("2026-12-21T05:59:59.500Z");
    expect(closingLabel(DEC_20)).toBe("Last day to order");
    vi.setSystemTime("2026-12-21T06:00:00Z");
    expect(closingLabel(DEC_20)).toBeNull();
  });
});
