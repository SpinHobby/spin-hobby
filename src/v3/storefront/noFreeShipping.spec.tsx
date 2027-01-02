import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, configure, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "../../lib/query";
import About from "../about/About";
import { buildTree } from "../categoryTree";
import { storeFormat } from "../format";
import Support from "../support/Support";
import type { Product } from "../types";
import { categoryCopy, homeCopy, SECTIONS, sectionCopy, seriesCopy } from "./landing";
import { CartDrawer } from "./Overlays";
import { BuyBox } from "./ProductPage";
import { ShopFacts } from "./ShopFacts";
import { TrustStrip } from "./Storefront";

const CONFIG = { shippingStandardCents: 899, shippingExpressCents: 1999, freeShippingThresholdCents: 0 };
vi.mock("../../lib/api", async (original) => ({
  ...(await original<typeof import("../../lib/api")>()),
  api: vi.fn(async (path: string) =>
    path === "/checkout/config" ? { ...CONFIG, freeShippingThresholdCents: storeFormat.freeShippingThresholdCents } : { items: [] },
  ),
}));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const FIGURE = {
  id: "item-1",
  variationId: "var-1",
  name: "Rem figure",
  images: [],
  priceCents: 5500,
  compareAtCents: null,
  currency: "CAD",
  status: "in",
  stockCount: 2,
} as unknown as Product;
const LINE = {
  variationId: "var-1",
  itemId: "item-1",
  name: "Rem figure",
  imageUrl: null,
  unitPriceCents: 5500,
  quantity: 1,
  isPreorder: false,
  maxPerCustomer: null,
};
const nothing = () => undefined;
const PLACES: [string, ReactNode][] = [
  [
    "a product page",
    <BuyBox
      key="buy"
      p={FIGURE}
      a={{
        currency: "CAD",
        inCart: () => false,
        wished: () => false,
        onAdd: nothing,
        onNotify: nothing,
        onWish: nothing,
        onOpen: nothing,
      }}
      inCartQty={0}
      cartSubtotal={0}
      onAddQty={nothing}
      onBuyNow={nothing}
      onViewCart={nothing}
      onToast={nothing}
    />,
  ],
  [
    "the cart",
    <CartDrawer
      key="cart"
      lines={[LINE]}
      subtotal={5500}
      currency="CAD"
      onQty={nothing}
      onAdd={nothing}
      onOpen={nothing}
      onClose={nothing}
    />,
  ],
  ["the facts on the home page", <TrustStrip key="trust" events={0} when="" />],
  ["the line above the phone header", <ShopFacts key="facts" />],
  ["the About page", <About key="about" />],
  ["the help page", <Support key="help" />],
];
const PROMISE = /(free|unlocked|ships? free)[^.]*shipping|ships? free|shipping is free|\$0(\.00)? CAD/i;

const original = storeFormat.freeShippingThresholdCents;
beforeEach(() => vi.stubGlobal("scrollTo", vi.fn()));
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
  storeFormat.freeShippingThresholdCents = original;
});
const text = async (place: ReactNode) => {
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>{place}</QueryClientProvider>
    </MemoryRouter>,
  );
  await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
  return document.body.textContent ?? "";
};

const tree = buildTree([{ id: "mini", name: "Tiny Things", parentId: null, sortOrder: 0 }]);
const descriptions = () =>
  [homeCopy(), ...SECTIONS.map((s) => sectionCopy(s.nav)!), categoryCopy(tree, "mini"), seriesCopy("Vocaloid", "vocaloid")].map(
    (c) => c.description,
  );

describe("a shop whose free-shipping amount is 0 offers no free shipping", () => {
  it.each(PLACES)("and %s promises none", async (_name, place) => {
    storeFormat.freeShippingThresholdCents = 0;
    expect(await text(place)).not.toMatch(PROMISE);
  });

  it("and the page descriptions promise none", () => {
    storeFormat.freeShippingThresholdCents = 0;
    for (const d of descriptions()) expect(d).toMatch(/^(?!.*(free shipping|\$|\{)).*[^,]\.$/);
  });
});

it("the help page says nothing of free shipping before the shop's amounts are read", () => {
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <Support />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(document.body.textContent).toContain("Shipping costs are shown in your cart before you pay.");
  expect(document.body.textContent).not.toMatch(PROMISE);
});

describe("a shop with a free-shipping amount still says so", () => {
  it.each(PLACES)("in %s", async (_name, place) => {
    storeFormat.freeShippingThresholdCents = 7500;
    expect(await text(place)).toMatch(PROMISE);
  });

  it("in the page descriptions", () => {
    storeFormat.freeShippingThresholdCents = 7500;
    const said = descriptions().filter((d) => d.endsWith(", free shipping over $75."));
    expect(said).toHaveLength(SECTIONS.filter((s) => s.description.includes("{freeShipping}")).length + 3);
  });

  it("in the help page's answer", async () => {
    storeFormat.freeShippingThresholdCents = 7500;
    await text(<Support />);
    expect((await screen.findAllByText(/Orders of \$75\.00 CAD or more ship free\. All prices/)).length).toBeGreaterThan(0);
  });
});
