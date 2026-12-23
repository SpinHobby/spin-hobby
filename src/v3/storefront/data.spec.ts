import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { purchaseCap, useCart } from "./data";
import type { Product } from "../types";

let nextId = 0;
function product(overrides: Partial<Product> = {}): Product {
  nextId++;
  return {
    id: `item-${nextId}`,
    variationId: `var-${nextId}`,
    name: `Product ${nextId}`,
    series: null,
    character: null,
    category: null,
    images: [], // keep empty: no photo code should run in these tests
    priceCents: 1000,
    compareAtCents: null,
    currency: "CAD",
    status: "in",
    stockCount: null,
    releaseMonth: null,
    orderByDate: null,
    rank: null,
    maxPerCustomer: null,
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe("purchaseCap", () => {
  it("is capped by the per-customer limit when there's plenty of stock", () => {
    expect(purchaseCap(product({ maxPerCustomer: 3, stockCount: 50 }))).toBe(3);
  });

  it("is capped by stock when there's no per-customer limit", () => {
    expect(purchaseCap(product({ maxPerCustomer: null, stockCount: 2 }))).toBe(2);
  });

  it("ignores stockCount for a pre-order", () => {
    expect(purchaseCap(product({ status: "pre", stockCount: 1, maxPerCustomer: null }))).toBe(99);
  });

  it("is never less than 1", () => {
    expect(purchaseCap(product({ maxPerCustomer: 0, stockCount: 0 }))).toBe(1);
  });
});

describe("useCart", () => {
  it("adding the same item twice adds to its quantity, not a second line", () => {
    const { result } = renderHook(() => useCart());
    const p = product({ priceCents: 1500 });

    act(() => result.current.add(p));
    act(() => result.current.add(p));

    expect(result.current.lines).toHaveLength(1);
    expect(result.current.lines[0].quantity).toBe(2);
    expect(result.current.count).toBe(2);
    expect(result.current.subtotal).toBe(3000);
  });

  it("quantity never passes purchaseCap, how many times ever it's added", () => {
    const { result } = renderHook(() => useCart());
    const p = product({ stockCount: 2, maxPerCustomer: null });

    act(() => result.current.add(p));
    act(() => result.current.add(p));
    act(() => result.current.add(p));

    expect(result.current.lines[0].quantity).toBe(2);
  });

  it("a per-customer limit caps the line even with stock to spare", () => {
    const { result } = renderHook(() => useCart());
    const p = product({ maxPerCustomer: 3, stockCount: 50 });

    act(() => result.current.add(p, 10));

    expect(result.current.lines[0].quantity).toBe(3);
  });

  it("removing: setQty(id, 0) drops the line (there is no separate remove)", () => {
    const { result } = renderHook(() => useCart());
    const p = product();

    act(() => result.current.add(p));
    expect(result.current.lines).toHaveLength(1);

    act(() => result.current.setQty(p.variationId, 0));

    expect(result.current.lines).toHaveLength(0);
    expect(result.current.count).toBe(0);
  });

  it("setQty updates the line's quantity", () => {
    const { result } = renderHook(() => useCart());
    const p = product({ maxPerCustomer: null });

    act(() => result.current.add(p));
    act(() => result.current.setQty(p.variationId, 5));

    expect(result.current.lines[0].quantity).toBe(5);
  });

  // The cart line now remembers the product's cap when it is added (lineCap in data.ts), so the cart page can no longer
  // raise an in-stock item above its stock count. This test used to record that gap; staging has since closed it.
  it("setQty clamps to the cap saved on the line, so not above the product's stock", () => {
    const { result } = renderHook(() => useCart());
    const p = product({ stockCount: 2, maxPerCustomer: null });

    act(() => result.current.add(p));
    act(() => result.current.setQty(p.variationId, 50));

    expect(result.current.lines[0].quantity).toBe(2);
  });
});
