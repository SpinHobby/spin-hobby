import { afterEach, describe, expect, it } from "vitest";
import { storeFormat } from "./format";
import { freeShippingLabel } from "./storeConfig";

describe("freeShippingLabel", () => {
  const originalThreshold = storeFormat.freeShippingThresholdCents;
  afterEach(() => {
    storeFormat.freeShippingThresholdCents = originalThreshold;
  });

  it.each([
    [7500, "$75 CAD"],
    [7550, "$75.50 CAD"],
    [150000, "$1,500 CAD"],
  ])("%i cents reads %s", (cents, label) => {
    storeFormat.freeShippingThresholdCents = cents;
    expect(freeShippingLabel()).toBe(label);
  });
});
