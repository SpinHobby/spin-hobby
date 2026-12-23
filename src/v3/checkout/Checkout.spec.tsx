import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Checkout from "./Checkout";
import { forgetHold, keepHold, markWaiting, waitingList } from "./ownHold";
import type { SettledPayment } from "./paymentSettled";

// What the page does with news of an earlier payment (the rules themselves: scripts/payment-settled.test.mjs). The shop's API is
// stood in for at fetch: every quote is answered from `ended`, by the items it asks about.

vi.mock("@paypal/react-paypal-js", () => ({
  PayPalScriptProvider: ({ children }: { children: React.ReactNode }) => children,
  PayPalButtons: (p: { createOrder: () => Promise<string>; onCancel: () => void }) => (
    <>
      <button onClick={() => void p.createOrder().catch(() => undefined)}>PayPal</button>
      <button onClick={p.onCancel}>Close PayPal</button>
    </>
  ),
}));

const EARLIER = 100;
const NOW = 101;
const line = (id: string) => ({
  variationId: id,
  itemId: `item-${id}`,
  name: `Item ${id}`,
  imageUrl: null,
  unitPriceCents: 1000,
  quantity: 1,
  isPreorder: false,
});
const CART = "spinhobby-cart-v3";
const cartNow = () => (JSON.parse(localStorage.getItem(CART) ?? "[]") as { variationId: string }[]).map((l) => l.variationId);

/** How the payment for these items ended, once it has. */
let ended: Record<string, SettledPayment>;
let provider: "test" | "paypal";
/** Answers the payment under way. */
let answerPayment: (status: number, body: object) => void;

function answer(path: string, body: { items?: { variationId: string }[] }): object | Promise<Response> {
  switch (path) {
    case "/checkout/config":
      return { provider, paypalClientId: "test", freeShippingThresholdCents: 7500 };
    case "/cart/quote": {
      const ids = body.items!.map((i) => i.variationId);
      const settled = ids.map((id) => ended[id]).find(Boolean) ?? null;
      const waitedOn = ids.includes("A") && !settled;
      const lines = ids.map((id) => ({ ...line(id), lineCents: 1000 }));
      const total = 1000 * ids.length;
      return {
        lines,
        subtotalCents: total,
        discountCents: 0,
        discount: null,
        discountMessage: null,
        shippingCents: 0,
        taxCents: 0,
        totalCents: total,
        warnings: [],
        paymentChecking: waitedOn ? "We're still checking your earlier payment." : null,
        paymentSettled: settled,
      };
    }
    case "/checkout/intent":
      return { orderId: NOW, provider, paypalOrderId: "PP-1", holdToken: "t".repeat(43) };
    case "/checkout/test-payment":
      return new Promise<Response>((resolve) => {
        answerPayment = (status, b) => resolve(Response.json(b, { status }));
      });
    default:
      return {};
  }
}

/** Lets `ms` pass for the page: its pauses, its questions to the API and their answers. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function open(path: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Checkout />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await pass(1000);
}
const settle = (id: string, paid: boolean) => {
  ended[id] = { orderId: EARLIER, paid, status: paid ? "paid" : "cancelled", items: [{ variationId: id, quantity: 1 }] };
};
const page = () => document.body.textContent;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("scrollTo", () => undefined);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const found = await answer(new URL(url).pathname, JSON.parse(String(init?.body ?? "{}")));
    return found instanceof Response ? found : Response.json({ success: true, ...found });
  });
  forgetHold();
  localStorage.clear();
  ended = {};
  provider = "test";
  localStorage.setItem("spinhobby-checkout-email", JSON.stringify("hana@buyer.test"));
  localStorage.setItem(
    "spinhobby-checkout-address",
    JSON.stringify({
      firstName: "Hana",
      lastName: "Test",
      address1: "500 Centre St S",
      address2: "",
      city: "Calgary",
      province: "AB",
      postalCode: "T2G 2C4",
      country: "CA",
      phone: "",
    }),
  );
  // the payment for A had no certain answer
  keepHold("t".repeat(43), EARLIER, { variationIds: ["A"], code: null });
  markWaiting({ order: EARLIER, variationIds: ["A"], code: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("news of an earlier payment", () => {
  it("waits until the payment under way has answered, and then keeps both apart", async () => {
    localStorage.setItem(CART, JSON.stringify([line("B")]));
    await open("/checkout");
    fireEvent.click(screen.getByRole("button", { name: /Place order/ }));
    await pass(1000);
    settle("A", true);
    await pass(31_000);
    expect(page()).not.toContain("Thank you!");

    answerPayment(504, { success: false, error: "We couldn't confirm your payment.", code: "PAYMENT_UNCONFIRMED" });
    await pass(1000);
    expect(page()).toContain(`Thank you! Order #${EARLIER}`);
    expect(page()).toContain("We're still checking your payment for another item");
    expect(page()).not.toContain("not paid yet");
    expect(waitingList().map((w) => w.order)).toEqual([NOW]);
  });

  it("waits while a PayPal window is open, and is told once it is closed", async () => {
    provider = "paypal";
    localStorage.setItem(CART, JSON.stringify([line("B")]));
    await open("/checkout");
    fireEvent.click(screen.getByRole("button", { name: "PayPal" }));
    settle("A", true);
    await pass(31_000);
    expect(page()).not.toContain("Thank you!");
    fireEvent.click(screen.getByRole("button", { name: "Close PayPal" }));
    await pass(0);
    expect(page()).toContain(`Thank you! Order #${EARLIER}`);
  });

  it("takes what it bought out of the cart while the buyer is on Buy now", async () => {
    localStorage.setItem(CART, JSON.stringify([line("A"), line("C")]));
    localStorage.setItem("spinhobby-buy-now-v1", JSON.stringify([line("B")]));
    await open("/checkout/now");
    settle("A", true);
    await pass(31_000);
    expect(page()).toContain("Another item is still in your cart and not paid yet");
    expect(cartNow()).toEqual(["C"]);
    expect(JSON.parse(localStorage.getItem("spinhobby-buy-now-v1")!)).toHaveLength(1);
  });

  it("is said on the empty cart: being checked, then how it ended", async () => {
    localStorage.setItem(CART, "[]");
    await open("/checkout");
    expect(page()).toContain("We're still checking whether your earlier payment went through");
    settle("A", false);
    await pass(31_000);
    expect(page()).toContain("Your earlier payment didn't go through, so you haven't been charged.");
    expect(page()).not.toContain("still checking");
    expect(waitingList()).toEqual([]);
  });
});
