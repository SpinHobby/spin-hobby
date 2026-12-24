import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { price, statusLabel, statusShort, storeFormat } from "./format";
import type { Product } from "./types";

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

  it("puts a comma between thousands, in both currencies", () => {
    expect(price(99999)).toBe("$999.99 CAD");
    expect(price(123450)).toBe("$1,234.50 CAD");
    expect(price(1234567890)).toBe("$12,345,678.90 CAD");
    expect(price(200000, "USD")).toBe("≈ $1,460.00 USD");
  });

  it("{ code: false } drops the code and the ≈ (a struck-out old price beside the real one)", () => {
    expect(price(5500, "CAD", { code: false })).toBe("$55.00");
    expect(price(5500, "USD", { code: false })).toBe("$40.15");
  });
});

describe("a pre-order's status line", () => {
  const today = "2026-12-16";
  const pre = (releaseMonth: string | null, orderByDate: string | null) =>
    ({ status: "pre", releaseMonth, orderByDate }) as unknown as Product;

  it("shows a last day to order that is still ahead, as before", () => {
    expect(statusLabel(pre("2027-03", "2026-12-20"), today)).toBe("Release Mar 2027 · order by Dec 20");
  });

  it("says today when the last day is today", () => {
    expect(statusLabel(pre("2027-03", "2026-12-16"), today)).toBe("Release Mar 2027 · order by today");
  });

  it("never shows TBA or a day that has passed", () => {
    expect(statusLabel(pre("2027-03", null), today)).toBe("Release Mar 2027 · pre-order now");
    expect(statusLabel(pre("2027-03", "2026-11-03"), today)).toBe("Release Mar 2027 · pre-order now");
  });

  it("says the release date is to be announced when there is none", () => {
    expect(statusLabel(pre(null, null), today)).toBe("Pre-order · release date to be announced");
    expect(statusLabel(pre(null, "2026-12-20"), today)).toBe("Release date to be announced · order by Dec 20");
  });

  it("the short form drops TBA", () => {
    expect(statusShort(pre(null, null))).toBe("Pre-order");
    expect(statusShort(pre("2027-03", null))).toBe("Pre-order · Mar 2027");
  });
});
