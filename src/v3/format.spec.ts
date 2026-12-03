import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { price, storeFormat } from "./format";

// storeFormat.fxCadUsd is mutable module state (/checkout/config replaces it at runtime), so pin it rather than
// trusting whatever the default happens to be.
const originalFx = storeFormat.fxCadUsd;
beforeEach(() => {
  storeFormat.fxCadUsd = 0.73;
});
afterEach(() => {
  storeFormat.fxCadUsd = originalFx;
});

describe("price", () => {
  it("shows CAD with its code, no ≈", () => {
    expect(price(5500)).toBe("$55.00 CAD");
    expect(price(1999)).toBe("$19.99 CAD");
  });

  it("shows USD as an estimate, converted from CAD", () => {
    expect(price(5500, "USD")).toBe("≈ $40.15 USD");
  });

  it("rounds to the cent even when the rate doesn't land on one", () => {
    storeFormat.fxCadUsd = 0.7146;
    expect(price(5500, "USD")).toBe("≈ $39.30 USD");
  });

  it("treats zero and missing prices as $0.00 CAD", () => {
    expect(price(0)).toBe("$0.00 CAD");
    expect(price(null)).toBe("$0.00 CAD");
    expect(price(undefined)).toBe("$0.00 CAD");
  });

  it("{ code: false } drops the code and the ≈ (a struck-out old price beside the real one)", () => {
    expect(price(5500, "CAD", { code: false })).toBe("$55.00");
    expect(price(5500, "USD", { code: false })).toBe("$40.15");
  });
});
