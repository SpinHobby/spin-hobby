import { describe, expect, it } from "vitest";
import { addressLine, collectorName, orderWords, partRefundCents } from "./orderView";
import type { Order } from "../types";

function order(overrides: Partial<Order> = {}): Order {
  return {
    id: 101,
    status: "paid",
    subtotal_cents: 5000,
    shipping_cents: 899,
    tax_cents: 295,
    total_cents: 6194,
    shipping_method: "standard",
    delivery_method: "ship",
    tracking_number: null,
    carrier: null,
    shipped_at: null,
    paid_at: "2026-12-01T18:00:00.000Z",
    billing_email: "buyer@example.com",
    created_at: "2026-12-01T17:59:00.000Z",
    ...overrides,
  };
}

describe("partRefundCents", () => {
  it("is what went back on an order that goes on", () => {
    expect(partRefundCents(order({ refunded_cents: 1500 }))).toBe(1500);
  });

  it("is 0 without a refund, after a full one, and from an API that doesn't say", () => {
    expect(partRefundCents(order({ refunded_cents: 0 }))).toBe(0);
    expect(partRefundCents(order({ refunded_cents: 6194, status: "refunded" }))).toBe(0);
    expect(partRefundCents(order())).toBe(0);
  });
});

describe("orderWords", () => {
  it("words a shipped order's statuses for the shopper, not the shop", () => {
    expect(orderWords(order({ stage: "to_ship" })).label).toBe("Paid");
    expect(orderWords(order({ stage: "to_ship" })).next).toContain("We're packing it");
    expect(orderWords(order({ status: "fulfilled" })).label).toBe("Paid");
    expect(orderWords(order({ status: "preorder_reserved", stage: "preorder" })).label).toBe("Pre-order reserved");
    expect(orderWords(order({ status: "shipped", stage: "shipped" })).label).toBe("Shipped");
  });

  it("words a pickup order as a pickup at every step", () => {
    const pickup = { delivery_method: "pickup" } as const;
    expect(orderWords(order({ ...pickup, stage: "to_pick_up" })).next).toContain("ready to pick up in Calgary");
    expect(orderWords(order({ ...pickup, stage: "ready_for_pickup" })).label).toBe("Ready for pickup");
    expect(orderWords(order({ ...pickup, status: "shipped", stage: "picked_up" })).label).toBe("Picked up");
  });

  it("says Cancelled, with the amount, for an order the shop cancelled after it was paid", () => {
    const cancelled = order({ status: "refunded", stage: "cancelled", refunded_cents: 6194 });
    expect(orderWords(cancelled)).toMatchObject({ label: "Cancelled", tone: "done" });
    expect(orderWords(cancelled).next).toContain("$61.94 CAD refunded");
    expect(orderWords({ ...cancelled, delivery_method: "pickup" }).label).toBe("Cancelled");
  });

  it("says the items are being checked for an order paid after it was cancelled", () => {
    expect(orderWords(order({ stage: "to_ship", after_cancel: true })).next).toContain("we're checking that we still have everything");
  });

  it("says Refunded for an order that was refunded, not cancelled", () => {
    expect(orderWords(order({ status: "refunded", stage: "refunded" })).label).toBe("Refunded");
  });
});

describe("addressLine and collectorName", () => {
  it("writes an address on one line, in the new and the older shape", () => {
    const rest = { city: "Toronto", province: "ON", postalCode: "M5J 2J2", country: "CA" };
    expect(addressLine({ address1: "200 Bay St", ...rest })).toBe("200 Bay St, Toronto, ON, M5J 2J2, CA");
    expect(addressLine({ address: { primary: "200 Bay St" }, ...rest })).toBe("200 Bay St, Toronto, ON, M5J 2J2, CA");
    expect(addressLine(null)).toBe("—");
  });

  it("names who collects a pickup order", () => {
    expect(collectorName({ firstName: "Test", lastName: "Buyer" })).toBe("Test Buyer");
    expect(collectorName(null)).toBeNull();
  });
});
