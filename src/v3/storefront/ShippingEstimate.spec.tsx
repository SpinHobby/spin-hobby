import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { forgetHold, holdAccount, keepHold } from "../checkout/ownHold";
import type { Currency } from "../format";
import type { Product } from "../types";
import type { CartLine } from "./data";
import { CartDrawer } from "./Overlays";
import { BuyBox } from "./ProductPage";
import { ShippingEstimate } from "./ShippingEstimate";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const TOKEN = "t".repeat(43);
const FIGURE = [{ variationId: "var-1", quantity: 1 }];
const LIVE = [
  { id: "canadapost:expedited", carrier: "Canada Post", service: "Expedited Parcel", cents: 1400, days: 3 },
  { id: "ups:express", carrier: "UPS", service: "Express", cents: 2650, days: 1 },
];
const FLAT = [
  { id: "spin-hobby:standard", carrier: "Spin Hobby", service: "Standard", cents: 899, days: null },
  { id: "spin-hobby:express", carrier: "Spin Hobby", service: "Express", cents: 1999, days: null },
];
const QUOTE = { lines: [{ isPreorder: false }], warnings: [] as { message: string }[], shippingOptions: LIVE, shippingLive: true };

/** What the server answers the next price asked for; everything else the drawer reads is empty. */
const answer = (quote: () => Promise<unknown>) =>
  vi.mocked(api).mockImplementation(((path: string) => (path === "/cart/quote" ? quote() : Promise.resolve({ items: [] }))) as typeof api);
const asked = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([path]) => path === "/cart/quote")
    .map(([, init]) => JSON.parse(init!.body as string) as Record<string, unknown>);

const page = (items = FIGURE, currency: Currency = "CAD") => (
  <MemoryRouter>
    <QueryClientProvider client={queryClient}>
      <ShippingEstimate items={items} currency={currency} />
    </QueryClientProvider>
  </MemoryRouter>
);
/** Opens the form and waits for its code. */
async function open(items = FIGURE, currency: Currency = "CAD") {
  const view = render(page(items, currency));
  fireEvent.click(screen.getByRole("button", { name: "Estimate shipping" }));
  await screen.findByLabelText("Postal code");
  return view;
}
/** The control under this label, whose text also holds the error while there is one. */
const field = (label: string) => screen.getByLabelText(new RegExp(`^${label}`)) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const press = () => fireEvent.click(screen.getByRole("button", { name: "Get estimate" }));
const news = () => screen.getByRole("status").textContent;

beforeEach(() => answer(() => Promise.resolve(QUOTE)));
afterEach(() => {
  cleanup();
  queryClient.clear();
  forgetHold();
  localStorage.clear();
  vi.mocked(api).mockReset();
});

describe("ShippingEstimate", () => {
  it("asks nothing until the button is pressed, then shows every option at checkout's prices", async () => {
    await open([{ variationId: "var-1", quantity: 2 }]);
    type("Postal code", "t2p1j9");
    expect(api).not.toHaveBeenCalled();

    press();

    await screen.findByText("About $14.00 CAD to T2P 1J9");
    expect(asked()).toEqual([
      { items: [{ variationId: "var-1", quantity: 2 }], shippingMethod: "standard", country: "CA", province: "AB", postalCode: "T2P 1J9" },
    ]);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Canada Post · Expedited Parcel3 business days$14.00 CAD",
      "UPS · Express1 business day$26.50 CAD",
    ]);
    expect(news()).not.toContain("flat shipping prices");
  });

  it("says when the prices are the shop's flat ones", async () => {
    answer(() => Promise.resolve({ ...QUOTE, shippingOptions: FLAT, shippingLive: false }));
    await open();
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("About $8.99 CAD to T2P 1J9");
    screen.getByText("These are the shop's flat shipping prices.");
  });

  it("says shipping is free over the free-shipping amount", async () => {
    answer(() => Promise.resolve({ ...QUOTE, shippingOptions: [{ ...LIVE[0], cents: 0 }, LIVE[1]] }));
    await open();
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("Shipping to T2P 1J9 is free");
    expect(screen.getAllByRole("listitem")[0].textContent).toContain("Free");
    expect(news()).not.toContain("$0");
  });

  it("asks for the state of a US address, and says duties and taxes are not included", async () => {
    await open(FIGURE, "USD");
    type("Postal code", "T2P 1J9");
    type("Country", "US");
    expect(field("ZIP code").value).toBe("");
    type("ZIP code", "98101");
    press();
    expect(field("State").getAttribute("aria-invalid")).toBe("true");
    expect(asked()).toEqual([]);

    type("State", "WA");
    press();
    await screen.findByText("≈ $10.22 USD to 98101");
    expect(asked()[0]).toMatchObject({ country: "US", province: "WA", postalCode: "98101" });
    expect(news()).toContain("doesn't include US import duties, taxes or carrier fees");
    expect(news()).toContain("You're charged in Canadian dollars.");
  });

  it("asks which territory a postal code shared by two is in", async () => {
    await open();
    type("Postal code", "X0A 0H0");
    type("Territory", "NU");
    press();
    await screen.findByText("About $14.00 CAD to X0A 0H0");
    expect(asked()[0]).toMatchObject({ province: "NU" });
  });

  it("answers a postal code that can't be right with a plain message and no request", async () => {
    await open();
    type("Postal code", "T2P");
    press();
    screen.getByText("Enter a full code, like A1A 1A1");
    expect(field("Postal code").getAttribute("aria-invalid")).toBe("true");
    expect(api).not.toHaveBeenCalled();
  });

  it("marks the estimate as out of date when the items or the place change", async () => {
    const { rerender } = await open();
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("About $14.00 CAD to T2P 1J9");

    rerender(page([{ variationId: "var-1", quantity: 3 }]));
    expect(news()).toBe("Something changed since that estimate. Get a new one.");

    press();
    await screen.findByText("About $14.00 CAD to T2P 1J9");
    type("Postal code", "T2P 1J8");
    expect(news()).toBe("Something changed since that estimate. Get a new one.");
  });

  it("gives the reason and no price for a sold-out item", async () => {
    answer(() => Promise.resolve({ ...QUOTE, lines: [], warnings: [{ message: "Rem Figure is sold out." }] }));
    await open();
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("Rem Figure is sold out.");
    expect(news()).toBe("Rem Figure is sold out.");
  });

  it("says a pre-order ships once it is released", async () => {
    answer(() => Promise.resolve({ ...QUOTE, lines: [{ isPreorder: true }] }));
    await open();
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("Pre-orders ship once they are released.");
  });

  it("says why when the request fails, and can be asked again", async () => {
    answer(() => Promise.reject(new Error("Can't reach the shop server.")));
    await open();
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("Shipping couldn't be estimated. Can't reach the shop server.");

    answer(() => Promise.resolve(QUOTE));
    press();
    await screen.findByText("About $14.00 CAD to T2P 1J9");
  });

  it("points to checkout when the server sends no options", async () => {
    answer(() => Promise.resolve({ lines: QUOTE.lines, warnings: [] }));
    await open();
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("Shipping can't be estimated right now. You'll see the price at checkout, before you pay.");
  });

  it("remembers the place on this device", async () => {
    await open();
    type("Postal code", "T2P 1J9");
    cleanup();
    await open();
    expect(field("Postal code").value).toBe("T2P 1J9");
  });

  it("sends the tab's own hold, so the shopper's unfinished checkout doesn't sell the item out to them", async () => {
    holdAccount("");
    keepHold(TOKEN, 41);
    await open();
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("About $14.00 CAD to T2P 1J9");
    expect(asked()[0].holdToken).toBe(TOKEN);
  });

  it("never sends a hold kept for another account", async () => {
    holdAccount("hana@example.com");
    keepHold(TOKEN, 41);
    await open();
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("About $14.00 CAD to T2P 1J9");
    expect(asked()[0]).not.toHaveProperty("holdToken");
  });
});

describe("the product page's estimate", () => {
  const FIGURE_PAGE: Product = {
    id: "item-1",
    variationId: "var-1",
    name: "Rem Figure",
    series: null,
    character: null,
    category: null,
    images: [],
    priceCents: 5500,
    compareAtCents: null,
    currency: "CAD",
    status: "in",
    stockCount: 5,
    releaseMonth: null,
    orderByDate: null,
    rank: null,
    maxPerCustomer: null,
  };
  const buyBox = (p: Product = FIGURE_PAGE, cartSubtotal = 0) =>
    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <BuyBox
            p={p}
            a={{
              currency: "CAD",
              inCart: () => false,
              wished: () => false,
              onAdd: vi.fn(),
              onNotify: vi.fn(),
              onWish: vi.fn(),
              onOpen: vi.fn(),
            }}
            inCartQty={0}
            cartSubtotal={cartSubtotal}
            onAddQty={vi.fn()}
            onBuyNow={vi.fn()}
            onViewCart={vi.fn()}
            onToast={vi.fn()}
          />
        </QueryClientProvider>
      </MemoryRouter>,
    );
  /** Only this flag matters here: the others are off, so nothing else on the page asks the server. */
  const flag = (on: boolean) => vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "shippingEstimate" && on);

  it("prices the quantity chosen there", async () => {
    flag(true);
    buyBox();
    screen.getByRole("button", { name: "Estimate shipping for this item" });
    fireEvent.click(screen.getByRole("button", { name: "Increase quantity" }));
    fireEvent.click(screen.getByRole("button", { name: "Estimate shipping for 2 of this item" }));
    await screen.findByLabelText("Postal code");
    type("Postal code", "T2P 1J9");
    press();
    await screen.findByText("About $14.00 CAD to T2P 1J9");
    expect(asked().map((body) => body.items)).toEqual([[{ variationId: "var-1", quantity: 2 }]]);
  });

  describe("beside a cart", () => {
    const ALONE = "This price is for this item alone. Your cart may ship for less.";
    async function estimateWith(cartSubtotal: number) {
      flag(true);
      buyBox(FIGURE_PAGE, cartSubtotal);
      fireEvent.click(screen.getByRole("button", { name: "Estimate shipping for this item" }));
      await screen.findByLabelText("Postal code");
      type("Postal code", "T2P 1J9");
      press();
    }

    it("says the price is for this item alone", async () => {
      await estimateWith(12000);
      await screen.findByText("About $14.00 CAD to T2P 1J9");
      screen.getByText(ALONE);
    });

    it("does not say so when the cart is empty", async () => {
      await estimateWith(0);
      await screen.findByText("About $14.00 CAD to T2P 1J9");
      expect(screen.queryByText(ALONE)).toBeNull();
    });

    it("does not say so when this item already ships free", async () => {
      answer(() => Promise.resolve({ ...QUOTE, shippingOptions: [{ ...LIVE[0], cents: 0 }, LIVE[1]] }));
      await estimateWith(12000);
      await screen.findByText("Shipping to T2P 1J9 is free");
      expect(screen.queryByText(ALONE)).toBeNull();
    });
  });

  it("is absent for a sold-out product, one with no price, and with the flag off", () => {
    flag(true);
    buyBox({ ...FIGURE_PAGE, status: "out" });
    buyBox({ ...FIGURE_PAGE, priceCents: 0 });
    flag(false);
    buyBox();
    expect(screen.queryByRole("button", { name: /^Estimate shipping/ })).toBeNull();
    expect(asked()).toEqual([]);
  });
});

describe("the cart drawer's estimate", () => {
  const LINE: CartLine = {
    variationId: "var-1",
    itemId: "item-1",
    name: "Rem Figure",
    imageUrl: null,
    unitPriceCents: 5500,
    quantity: 1,
    isPreorder: false,
    maxPerCustomer: null,
  };
  const drawer = () =>
    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <CartDrawer lines={[LINE]} subtotal={5500} currency="CAD" onQty={vi.fn()} onAdd={vi.fn()} onOpen={vi.fn()} onClose={vi.fn()} />
        </QueryClientProvider>
      </MemoryRouter>,
    );

  it("is there with the flag on", () => {
    drawer();
    screen.getByRole("button", { name: "Estimate shipping" });
  });

  it("is absent with the flag off", () => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    drawer();
    screen.getByText("Shipping and taxes are calculated at checkout.");
    expect(screen.queryByRole("button", { name: "Estimate shipping" })).toBeNull();
    expect(asked()).toEqual([]);
  });
});
