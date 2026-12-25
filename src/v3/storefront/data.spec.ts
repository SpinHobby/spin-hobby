import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { purchaseCap, startBuyNow, useBuyNow, useCart, type CartLine } from "./data";
import { adoptSharedBuyNow } from "./savedLines";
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
  sessionStorage.clear();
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

describe("the cart, across tabs and the parts of a page", () => {
  const CART = "spinhobby-cart-v3";
  const saved = (key = CART) => JSON.parse(localStorage.getItem(key)!) as CartLine[];
  /** Another tab saves this (null: it cleared the storage), and the browser tells this one. */
  const otherTab = (key: string | null, value: string | null) =>
    act(() => {
      if (key === null) localStorage.clear();
      else if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      window.dispatchEvent(new StorageEvent("storage", { key, newValue: value }));
    });
  afterEach(() => vi.restoreAllMocks());

  it("follows an item added, changed or removed in another tab, and writes nothing back", () => {
    const { result } = renderHook(() => useCart());
    const p = product();
    act(() => result.current.add(p));
    const [line] = saved();
    const write = vi.spyOn(Storage.prototype, "setItem");
    const other = (lines: CartLine[]) => {
      otherTab(CART, JSON.stringify(lines));
      expect(result.current.lines).toEqual(lines);
      expect(write).toHaveBeenCalledTimes(1); // the other tab's own
      write.mockClear();
    };
    other([{ ...line, quantity: 3 }]);
    other([line, { ...line, variationId: "var-other" }]);
    other([]);
  });

  it("changes what is saved now, not what this tab drew before", () => {
    const { result } = renderHook(() => useCart());
    const [mine, theirs] = [product(), product()];
    act(() => result.current.add(mine));
    const [line] = saved();
    // saved by another tab a moment ago; the browser hasn't told this one yet
    localStorage.setItem(CART, JSON.stringify([line, { ...line, variationId: theirs.variationId }]));
    act(() => result.current.setQty(mine.variationId, 0));
    expect(saved().map((l) => l.variationId)).toEqual([theirs.variationId]);
    expect(result.current.lines).toEqual(saved());
  });

  it("is one cart for every part of the page, with Buy now apart from it", () => {
    const parts = renderHook(() => ({ a: useCart(), b: useCart(), now: useBuyNow() }));
    const [p, single] = [product(), product()];
    act(() => parts.result.current.a.add(p));
    expect(parts.result.current.b.has(p.variationId)).toBe(true);
    act(() => startBuyNow(single));
    expect(parts.result.current.now.lines.map((l) => l.variationId)).toEqual([single.variationId]);
    expect(parts.result.current.a.lines.map((l) => l.variationId)).toEqual([p.variationId]);
  });

  it("is up to date again when the Back button brings the page back whole", () => {
    const { result } = renderHook(() => useCart());
    act(() => result.current.add(product()));
    localStorage.setItem(CART, "[]");
    act(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    expect(result.current.count).toBe(0);
  });

  it.each(["not json", "{}", "null", '"text"', "[null, 7, {}]"])("reads damaged storage (%s) as empty, and can be filled again", (raw) => {
    localStorage.setItem(CART, raw);
    const { result } = renderHook(() => useCart());
    expect(result.current.lines).toEqual([]);
    act(() => result.current.add(product()));
    expect(saved()).toHaveLength(1);
  });

  it("empties when another tab clears the storage", () => {
    const { result } = renderHook(() => useCart());
    act(() => result.current.add(product()));
    otherTab(null, null);
    expect(result.current.count).toBe(0);
  });

  it("keeps working for this page when the browser blocks its storage", () => {
    const blocked = () => {
      throw new DOMException("Blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    const { result } = renderHook(() => useCart());
    const p = product();
    act(() => result.current.add(p));
    expect(result.current.count).toBe(1);
    act(() => result.current.setQty(p.variationId, 0));
    expect(result.current.count).toBe(0);
  });
});

describe("Buy now, one item for each tab", () => {
  const TAKEN = "spinhobby-buy-now-taken";
  const held = (now: { lines: CartLine[] }) => now.lines.map((l) => [l.variationId, l.quantity]);
  /** An order of another tab took these; `told`: the browser has said so here. */
  const otherTabOrders = (orderId: number, items: [Product, number][], told = true) =>
    act(() => {
      const saved = JSON.parse(localStorage.getItem(TAKEN) ?? "[]") as object[];
      const order = { orderId, items: items.map(([p, quantity]) => ({ variationId: p.variationId, quantity })) };
      localStorage.setItem(TAKEN, JSON.stringify([...saved, order]));
      if (told) window.dispatchEvent(new StorageEvent("storage", { key: TAKEN }));
    });
  /** The same tab after a reload: a new page over the same storage. */
  const reloaded = async () => {
    vi.resetModules();
    const fresh = await import("./data");
    return renderHook(() => fresh.useBuyNow()).result.current;
  };
  afterEach(() => vi.restoreAllMocks());

  it("is kept in the tab's own storage, through a reload", async () => {
    const p = product();
    startBuyNow(p, 2);
    expect(Object.values(localStorage).join()).not.toContain(p.variationId);
    expect(held(await reloaded())).toEqual([[p.variationId, 2]]);
  });

  const BUY_NOW = "spinhobby-buy-now-v1";
  /** An earlier version of the site kept this item for every tab. */
  const keptByEarlierVersion = (p: Product, qty: number) => {
    startBuyNow(p, qty);
    localStorage.setItem(BUY_NOW, sessionStorage.getItem(BUY_NOW)!);
    sessionStorage.clear();
  };

  it("takes over the item an earlier version kept for every tab, once", async () => {
    const p = product();
    keptByEarlierVersion(p, 2);
    adoptSharedBuyNow();
    expect(localStorage.getItem(BUY_NOW)).toBeNull();
    expect(held(await reloaded())).toEqual([[p.variationId, 2]]);
    sessionStorage.clear(); // another tab
    adoptSharedBuyNow();
    expect(held(await reloaded())).toEqual([]);
  });

  it("keeps its own item, or none once that was removed, whatever an earlier version left", async () => {
    const [old, mine] = [product(), product()];
    keptByEarlierVersion(old, 1);
    const { result } = renderHook(() => useBuyNow());
    act(() => startBuyNow(mine));
    adoptSharedBuyNow();
    expect(held(await reloaded())).toEqual([[mine.variationId, 1]]);
    act(() => result.current.setQty(mine.variationId, 0));
    adoptSharedBuyNow();
    expect(held(await reloaded())).toEqual([]);
  });

  it("loses only the units an order took, whichever tab placed it", () => {
    const [mine, theirs] = [product(), product()];
    const { result } = renderHook(() => useBuyNow());
    act(() => startBuyNow(mine, 3));
    otherTabOrders(1, [[theirs, 1]]);
    expect(held(result.current)).toEqual([[mine.variationId, 3]]);
    otherTabOrders(2, [[mine, 1]]);
    expect(held(result.current)).toEqual([[mine.variationId, 2]]);
    expect(result.current.ordered).toBe(false);
    act(() => void result.current.take(3, [{ variationId: mine.variationId, quantity: 2 }]));
    expect(held(result.current)).toEqual([]);
    expect(result.current.ordered).toBe(true);
  });

  it("takes an order's units once, however often it is heard of and across a reload", async () => {
    const p = product();
    const { result } = renderHook(() => useBuyNow());
    act(() => startBuyNow(p, 3));
    const bought = [{ variationId: p.variationId, quantity: 1 }];
    act(() => void result.current.take(1, bought));
    act(() => void result.current.take(1, bought));
    act(() => result.current.setQty(p.variationId, 2));
    expect(held(await reloaded())).toEqual([[p.variationId, 2]]);
  });

  it("hears on its next page of an order placed while it was away", async () => {
    const p = product();
    startBuyNow(p);
    otherTabOrders(1, [[p, 1]], false);
    expect(await reloaded()).toMatchObject({ count: 0, ordered: true });
  });

  it("can be the same item again after an order of it", () => {
    const p = product();
    const { result } = renderHook(() => useBuyNow());
    otherTabOrders(1, [[p, 1]]);
    act(() => startBuyNow(p));
    expect(held(result.current)).toEqual([[p.variationId, 1]]);
  });

  it("removed by the shopper is not called ordered", () => {
    const p = product();
    const { result } = renderHook(() => useBuyNow());
    act(() => startBuyNow(p));
    act(() => result.current.setQty(p.variationId, 0));
    expect(result.current).toMatchObject({ count: 0, ordered: false });
  });

  it.each(["not json", "{}", "[null, 7, {}]", '[{"orderId":1,"items":"x"}]', '[{"orderId":1,"items":[null]}]'])(
    "isn't upset by damaged news of orders (%s)",
    (raw) => {
      localStorage.setItem(TAKEN, raw);
      const p = product();
      const { result } = renderHook(() => useBuyNow());
      act(() => startBuyNow(p));
      act(() => void result.current.take(5, [{ variationId: p.variationId, quantity: 1 }]));
      expect(result.current.ordered).toBe(true);
    },
  );

  it("keeps working for this page when the browser blocks its storage", () => {
    const blocked = () => {
      throw new DOMException("Blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    const p = product();
    const { result } = renderHook(() => useBuyNow());
    act(() => startBuyNow(p));
    expect(result.current.count).toBe(1);
    act(() => void result.current.take(1, [{ variationId: p.variationId, quantity: 1 }]));
    expect(result.current.count).toBe(0);
  });
});
