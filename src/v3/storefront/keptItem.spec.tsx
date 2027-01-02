import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { BrowserRouter, MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { buildTree } from "../categoryTree";
import { keptTokens } from "../checkout/ownHold";
import type { Product } from "../types";
import { asKept, takeKeptLink, type KeptItem } from "./keptItem";
import { ProductPage } from "./ProductPage";

vi.mock("../../lib/api", async (original) => ({
  ...(await original<typeof import("../../lib/api")>()),
  api: vi.fn(),
  getSession: () => null,
}));

const TOKEN = "k".repeat(43);
const sold = {
  id: "ABC",
  variationId: "abc-v",
  name: "Rem Figure",
  series: null,
  character: null,
  category: null,
  images: [],
  priceCents: 5500,
  compareAtCents: null,
  currency: "CAD",
  status: "out",
  stockCount: 0,
  kept: true,
  releaseMonth: null,
  orderByDate: null,
  rank: null,
  maxPerCustomer: null,
} as Product;
const item: KeptItem = { productId: "ABC", variationId: "abc-v", until: "2027-01-08T20:00:00.000Z", available: true };

/** What POST /cart/kept answers. */
let answer: () => Promise<{ items: KeptItem[] }>;
const askedKept = () => vi.mocked(api).mock.calls.filter(([path]) => path === "/cart/kept");

const open = (router = (page: ReactNode) => <MemoryRouter initialEntries={["/product/abc"]}>{page}</MemoryRouter>) =>
  render(
    <QueryClientProvider client={queryClient}>
      {router(
        <ProductPage
          id="abc"
          initial={null}
          a={{ currency: "CAD", inCart: () => false, wished: () => false, onAdd() {}, onNotify() {}, onWish() {}, onOpen() {} }}
          tree={buildTree([])}
          cartQty={() => 0}
          cartSubtotal={0}
          cartLines={[]}
          onAddQty={() => {}}
          onBuyNow={() => {}}
          onViewCart={() => {}}
          onCategory={() => {}}
          onHome={() => {}}
          onToast={() => {}}
        />,
      )}
    </QueryClientProvider>,
  );
const arriveBy = (link: string) => {
  window.history.replaceState(null, "", link);
  takeKeptLink();
};

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  answer = async () => ({ items: [item] });
  vi.mocked(api).mockImplementation((async (path: string) => {
    if (path === "/cart/kept") return answer();
    if (path.startsWith("/square/catalog/")) return { item: sold };
    return { items: [] };
  }) as typeof api);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.mocked(api).mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the emailed link", () => {
  it("leaves its token with the tab and not in the address, which keeps the rest", () => {
    arriveBy(`/product/abc/rem-figure?utm_source=email#kept=${TOKEN}`);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/product/abc/rem-figure?utm_source=email");
    expect(keptTokens()).toEqual([TOKEN]);
  });

  it("is left alone when it is not one, or with the feature off", () => {
    for (const link of ["/product/abc#reviews", "/product/abc#kept=short", `/cart#kept=${TOKEN}`]) {
      arriveBy(link);
      expect(window.location.pathname + window.location.hash).toBe(link);
    }
    vi.spyOn(features, "isOn").mockReturnValue(false);
    arriveBy(`/product/abc#kept=${TOKEN}`);
    expect(keptTokens()).toEqual([]);
  });
});

describe("the product page", () => {
  it("says until when it is kept, and sells it, to the shopper with the link", async () => {
    arriveBy(`/product/abc#kept=${TOKEN}`);
    open();
    expect((await screen.findByText(/Kept for you until Jan 8/)).textContent).toContain("Calgary time");
    expect(screen.getByRole("button", { name: /^Add to cart/ })).toBeTruthy();
    expect(screen.queryByText(/Not available right now/)).toBeNull();
    expect(JSON.parse(String(askedKept()[0][1]?.body))).toEqual({ tokens: [TOKEN] });
  });

  it("says it is not available to everyone else, who can still ask to be told, and asks nothing more of the server", async () => {
    open();
    await screen.findByText(/Kept for a shopper who asked for it/);
    expect(screen.getByRole("button", { name: "Notify me when it's back" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Add to cart/ })).toBeNull();
    expect(askedKept()).toEqual([]);
  });

  it("takes a link opened in the tab that shows the product already, also a second one", async () => {
    window.history.replaceState(null, "", "/product/abc/rem-figure");
    open((page) => <BrowserRouter>{page}</BrowserRouter>);
    await screen.findByText(/Kept for a shopper who asked for it/);
    const follow = (token: string) =>
      act(async () => {
        window.history.pushState(null, "", `#kept=${token}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
    await follow(TOKEN);
    await screen.findByText(/Kept for you until Jan 8/);
    expect(window.location.pathname + window.location.hash).toBe("/product/abc/rem-figure");
    const second = "m".repeat(43);
    await follow(second);
    expect(window.location.hash).toBe("");
    expect(JSON.parse(String(askedKept().at(-1)![1]?.body))).toEqual({ tokens: [second, TOKEN] });
  });

  it("is sold out for that shopper too once the unit is gone", async () => {
    answer = async () => ({ items: [{ ...item, available: false }] });
    arriveBy(`/product/abc#kept=${TOKEN}`);
    open();
    await screen.findByText("Sold out.");
    expect(screen.queryByText(/Kept for you/)).toBeNull();
  });
});

describe("asKept", () => {
  it("adds the kept unit to what everyone can buy, and changes nothing else", () => {
    const two = { ...sold, kept: undefined, status: "in", stockCount: 1 } as Product;
    expect(asKept(two, item)).toMatchObject({ status: "in", stockCount: 2 });
    expect(asKept(sold, item)).toMatchObject({ status: "low", stockCount: 1 });
    expect(asKept(sold, undefined)).toBe(sold);
    expect(asKept({ ...two, status: "pre" }, item)).toMatchObject({ status: "pre", stockCount: 1 });
  });
});
