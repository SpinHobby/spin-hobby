import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { buildTree } from "../categoryTree";
import type { Product } from "../types";
import { ProductPage } from "./ProductPage";

vi.mock("../../lib/api", async (original) => ({
  ...(await original<typeof import("../../lib/api")>()),
  api: vi.fn(),
  getSession: () => null,
}));

const rem = {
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
  status: "in",
  stockCount: 1,
  releaseMonth: null,
  orderByDate: null,
  rank: null,
  maxPerCustomer: null,
} as Product;

/** What the product request answers: a status to fail with, or null for the product. */
let failWith: number | null;
const asked = () =>
  vi
    .mocked(api)
    .mock.calls.map(([path]) => path)
    .filter((path) => path.startsWith("/square/catalog/"));
const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute("content") ?? null;

/** The address the page is at, as text on it. */
function At() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="at">{pathname + search + hash}</output>;
}

const open = (at = "/product/abc", initial: Product | null = null) =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[at]}>
        <ProductPage
          id="abc"
          initial={initial}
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
        />
        <At />
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  failWith = null;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.mocked(api).mockImplementation((async (path: string) => {
    if (!path.startsWith("/square/catalog/")) return { items: [], total: 0, reviews: [] };
    if (failWith !== null) throw Object.assign(new Error("It failed."), { status: failWith });
    return { item: rem };
  }) as typeof api);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.mocked(api).mockReset();
  vi.unstubAllGlobals();
  document.head.querySelector('meta[name="robots"]')?.remove();
});

describe("a product page whose product could not be read", () => {
  it("says the product isn't available, and keeps the page out of search results, when it was not found", async () => {
    failWith = 404;
    open();
    await screen.findByRole("heading", { name: "This product isn't available" });
    expect(robots()).toBe("noindex, nofollow");
    expect(asked()).toEqual(["/square/catalog/abc", "/square/catalog/ABC"]);
  });

  it.each([500, 429, 0])("offers to try again on any other failure (%i), and then shows the product", async (status) => {
    failWith = status;
    open();
    await screen.findByRole("heading", { name: "We couldn't load this product" });
    expect(robots()).toBeNull();
    expect(asked()).toEqual(["/square/catalog/abc"]);

    failWith = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "Rem Figure" });
    expect(screen.queryByText("We couldn't load this product")).toBeNull();
  });

  it("keeps showing what the card knew", async () => {
    failWith = 500;
    open("/product/abc", rem);
    await vi.waitFor(() => expect(queryClient.getQueryState(["product", "abc"])?.status).toBe("error"));
    expect(screen.getByRole("heading", { name: "Rem Figure" })).toBeTruthy();
    expect(robots()).toBeNull();
  });
});

describe("a product page opened at an older name's address", () => {
  it("moves to the name of today and keeps the rest of the link", async () => {
    open("/product/ABC/old-name?utm_source=email#reviews");
    await vi.waitFor(() => expect(screen.getByTestId("at").textContent).toBe("/product/abc/rem-figure?utm_source=email#reviews"));
  });
});

describe("what the product page tells search engines", () => {
  const offers = () =>
    (
      JSON.parse(document.head.querySelector('script[data-seo="jsonld"]')?.textContent ?? "[]") as { "@type": string; offers?: object }[]
    ).find((block) => block["@type"] === "Product")?.offers;

  it("gives a priced item's price, and offers an item without an online price at none", async () => {
    open("/product/abc", rem);
    expect(offers()).toMatchObject({ price: "55.00", priceCurrency: "CAD" });
    cleanup();
    open("/product/abc", { ...rem, priceCents: 0 });
    expect(document.head.querySelector('script[data-seo="jsonld"]')?.textContent).toContain('"name":"Rem Figure"');
    expect(offers()).toBeUndefined();
  });
});
