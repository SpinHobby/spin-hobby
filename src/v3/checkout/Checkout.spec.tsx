import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, configure, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { announce } from "../../components/hooks";
import { RouteAnnouncer } from "../../components/navigation/RouteAnnouncer";
import { getSession, signOut } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { useCart, type CartLine } from "../storefront/data";
import { noteTakenOut, savedLines } from "../storefront/savedLines";
import { ASK_FOR_MS } from "./unsureNews";
import Checkout from "./Checkout";
import type { ConfirmedOrder } from "./orderConfirmation";
import {
  forgetHold,
  holdAccount,
  holdProof,
  keepHold,
  markWaiting,
  orderPaid,
  placedEmail,
  rememberCode,
  stopWaiting,
  waitingList,
  type WaitingOn,
} from "./ownHold";
import {
  CHARGE_ANSWER_LOST,
  CHECK_ENDED,
  CHECKING_HERE,
  NOT_PAID,
  NOT_PAID_UPDATE_FIRST,
  PAID_BESIDE,
  PAID_AFTER_CANCEL,
  PAY_AGAIN_RISK,
  SIGNED_OUT_EMPTY,
  SIGNED_OUT_WHILE_CHECKING,
  UNANSWERED_HERE,
  REFUNDED,
  type OwnPayment,
  type PaymentNews,
  type SettledPayment,
} from "./paymentSettled";

// each test waits through several real pricing pauses, and a busy computer makes every one of them longer
configure({ asyncUtilTimeout: 20_000 });
vi.setConfig({ testTimeout: 60_000 });

// The providers' own buttons load their scripts from PayPal and Square; here each is a plain button that calls checkout the same way.
/** The PayPal window stays open after Pay is pressed, until "Close PayPal"; otherwise it is approved at once. */
let paypalStaysOpen = false;
/** Approves the PayPal window opened last, as the page was when it opened. */
let approvePayPal: () => Promise<void>;
/** How many PayPal windows were opened: none by a press that checkout turned down. */
let paypalOpened = 0;
vi.mock("@paypal/react-paypal-js", () => ({
  PayPalScriptProvider: ({ children }: { children: React.ReactNode }) => children,
  PayPalButtons: (p: {
    disabled: boolean;
    onClick: (data: object, actions: { resolve: () => Promise<void>; reject: () => Promise<void> }) => Promise<void> | void;
    createOrder: () => Promise<string>;
    onApprove: (data: { orderID: string }) => Promise<void>;
    onCancel: () => void;
  }) => {
    const press = () => {
      // like PayPal's own: only the answer handed back stops the window, not the call to reject by itself
      const turnedDown = Promise.resolve();
      const answer = p.onClick({}, { resolve: () => Promise.resolve(), reject: () => turnedDown });
      if (answer === turnedDown || p.disabled) return;
      paypalOpened++;
      void p.createOrder().then(
        (orderID) => {
          approvePayPal = () => p.onApprove({ orderID });
          return paypalStaysOpen ? undefined : approvePayPal();
        },
        () => undefined,
      );
    };
    return (
      <>
        <button type="button" disabled={p.disabled} onClick={press}>
          Pay
        </button>
        {/* PayPal's own buttons are only faded while off: a press on them is still reported, though no window opens */}
        <button type="button" onClick={press}>
          Faded PayPal
        </button>
        <button type="button" onClick={p.onCancel}>
          Close PayPal
        </button>
      </>
    );
  },
}));
/** What Square's card form answers when Pay is pressed. */
let cardAnswers: () => Promise<{ sourceId: string }>;
/** The billing details Square's card form was given last, for the bank's check. */
let cardBilling: object;
vi.mock("./Payments", async (original) => ({
  ...(await original<typeof import("./Payments")>()),
  SquarePay: (p: { disabled: boolean; billing: object; pay: (tokenize: () => Promise<{ sourceId: string }>) => Promise<void> }) => {
    cardBilling = p.billing;
    return (
      <button type="button" disabled={p.disabled} onClick={() => void p.pay(cardAnswers)}>
        Pay
      </button>
    );
  },
}));

const TOKEN = "t".repeat(43);
const ORDER = 149;
const NEXT_ORDER = 150;
const REM = { variationId: "v-rem", name: "Rem figure", unitPriceCents: 5000 };
const MIKU = { variationId: "v-miku", name: "Miku figure", unitPriceCents: 3000 };
const ASUKA = { variationId: "v-asuka", name: "Asuka figure", unitPriceCents: 2000 };
const CHECKING = "We're still checking your earlier payment. Please don't pay again yet.";

const STILL: PaymentNews = { paymentChecking: CHECKING, paymentSettled: null };
const SILENT: PaymentNews = { paymentChecking: null, paymentSettled: null };
const settled = (paid: boolean, overrides: Partial<SettledPayment> = {}): PaymentNews => ({
  paymentChecking: null,
  paymentSettled: {
    orderId: ORDER,
    paid,
    status: paid ? "paid" : "cancelled",
    items: [{ variationId: REM.variationId, quantity: 1 }],
    ...overrides,
  },
});

interface Asked {
  items: { variationId: string; quantity: number }[];
  discountCode?: string;
  email?: string;
  holdToken?: string;
  aboutOrder?: number;
}
const asks = (asked: Asked, item: { variationId: string }) => asked.items.some((i) => i.variationId === item.variationId);

/** The shop's totals for what was asked, with nothing to say about any earlier payment. */
function totals({ items }: Asked) {
  const lines = items.map(({ variationId, quantity }) => {
    const item = [REM, MIKU, ASUKA].find((i) => i.variationId === variationId)!;
    return { ...item, itemId: variationId, imageUrl: null, quantity, isPreorder: false, lineCents: item.unitPriceCents * quantity };
  });
  const subtotalCents = lines.reduce((sum, l) => sum + l.lineCents, 0);
  return {
    lines,
    subtotalCents,
    discountCents: 0,
    discount: null as { code: string; label: string } | null,
    discountMessage: null as string | null,
    shippingCents: 899,
    taxCents: 0,
    totalCents: subtotalCents + 899,
    warnings: [] as { variationId: string; code: string; message: string }[],
    ...SILENT,
  };
}

const json = (status: number, body: object) =>
  new Response(JSON.stringify({ success: status < 400, ...body }), { status, headers: { "Content-Type": "application/json" } });
const refusal = (status: number, code: string, error: string) => () => json(status, { code, error });

type Provider = "test" | "square" | "paypal";

/**
 * The shop's API as checkout meets it. `quote` and `payment` may be changed while the page is open; `quotes` is what it asked for,
 * `order` the one a press on Pay makes.
 */
function fakeShop(provider: Provider = "test") {
  const shop = {
    quotes: [] as Asked[],
    /** Everything sent to the shop, in order. */
    sent: [] as { method: string; path: string; body: unknown }[],
    quoteStatus: 200,
    /** Settings of the shop beside the usual ones (an offer of local pickup). */
    settings: {} as { pickupInstructions?: string; freeShippingThresholdCents?: number },
    payments: 0,
    order: ORDER,
    quote: (asked: Asked): object => totals(asked),
    /** The whole answer to a quote, for one that comes late. */
    answer: (asked: Asked): Response | Promise<Response> => json(shop.quoteStatus, shop.quote(asked)),
    payment: (): Response | Promise<Response> => json(200, { orderId: ORDER, status: "paid" }),
    /** How often the confirmation asked for its order, and what it is told. */
    lookups: 0,
    confirmation: (): Response => json(404, { error: "Not found" }),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    shop.sent.push({ method: init?.method ?? "GET", path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    switch (path) {
      case "/checkout/config":
        return json(200, { provider, paypalClientId: "test-client", freeShippingThresholdCents: 7500, ...shop.settings });
      case "/cart/quote": {
        const asked = JSON.parse(String(init?.body)) as Asked;
        shop.quotes.push(asked);
        return shop.answer(asked);
      }
      case "/checkout/intent":
        return json(200, { orderId: shop.order, provider, paypalOrderId: "PAYPAL-1", holdToken: TOKEN });
      case "/checkout/test-payment":
      case "/square/payments":
      case "/paypal/capture":
        shop.payments++;
        return shop.payment();
      case "/orders/confirmation":
        shop.lookups++;
        return shop.confirmation();
      default:
        return json(404, { error: "Not found" });
    }
  });
  return shop;
}

const CART = "spinhobby-cart-v3";
const BUY_NOW = "spinhobby-buy-now-v1";
function fill(key: string, items: (typeof REM)[]) {
  const lines: CartLine[] = items.map((i) => ({
    ...i,
    itemId: i.variationId,
    imageUrl: null,
    quantity: 1,
    isPreorder: false,
    maxPerCustomer: null,
  }));
  (key === BUY_NOW ? sessionStorage : localStorage).setItem(key, JSON.stringify(lines));
}
const fillCart = (...items: (typeof REM)[]) => fill(CART, items);
const listed = (key: string) => savedLines(key).map((l) => l.variationId);
const inCart = () => listed(CART);
/** The cart is saved just after the page shows what changed it, so what it holds is waited for. */
const cartHolds = (...items: { variationId: string }[]) => waitFor(() => expect(inCart()).toEqual(items.map((i) => i.variationId)));

/** This tab pressed Pay for these items earlier and never heard how it ended. */
function waitOn(order: number, item: { variationId: string }) {
  keepHold(TOKEN, order);
  markWaiting({ order, variationIds: [item.variationId], code: null });
}

const open = (path = "/checkout") =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Checkout />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const payButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /^(Pay$|Place order)/ });
/** The same button while it is hidden: out of the tab order and of what a screen reader finds. */
const hiddenPayButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /^(Pay$|Place order)/, hidden: true });
const payable = () => waitFor(() => expect(payButton().disabled).toBe(false));
const confirmed = () => screen.findByRole("heading", { name: `Thank you! Order #${ORDER}` });
const cantFindOut = new RegExp(UNANSWERED_HERE.slice(0, 80));
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Signs in or out in another tab, which this one follows. */
const signedInAs = (email: string) => {
  const session = email && { accessToken: "a", refreshToken: "r", expiresAt: Date.now() / 1000 + 3600, user: { email } };
  if (session) localStorage.setItem("spinhobby-session", JSON.stringify(session));
  else localStorage.removeItem("spinhobby-session");
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "spinhobby-session" })));
};

// Where the clock of the test before stopped. Tests step over minutes, so a clock set back to the real time for each could mark a payment
// waited on at the very millisecond an earlier test marked one of the same order: ownHold would take it for that one, ended already.
let clock = 0;
beforeEach(() => {
  paypalStaysOpen = false;
  paypalOpened = 0;
  cardAnswers = () => Promise.resolve({ sourceId: "card-token" });
  // the page asks again every 30 seconds: the tests step over that, while everything else runs at its own pace
  vi.useFakeTimers({ shouldAdvanceTime: true, now: Math.max(Date.now(), clock + 1) });
  vi.stubGlobal("scrollTo", vi.fn());
  localStorage.setItem("spinhobby-checkout-email", JSON.stringify("hana@example.com"));
  localStorage.setItem(
    "spinhobby-checkout-address",
    JSON.stringify({
      firstName: "Hana",
      lastName: "Sato",
      address1: "100 8 Ave SE",
      address2: "",
      city: "Calgary",
      province: "AB",
      postalCode: "T2G 0K6",
      country: "CA",
      phone: "",
    }),
  );
  fillCart(REM);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  // what the tab keeps also lives in ownHold's memory: another account drops what was set aside, then the rest is forgotten
  holdAccount("next-test@example.com");
  forgetHold();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  clock = Date.now();
  vi.useRealTimers();
});

describe("Checkout, once an earlier payment with no certain answer is settled", () => {
  it("keeps Pay off while it is checked, and opens it with one sentence once it didn't go through", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...STILL });
    waitOn(ORDER, REM);
    open();
    const said = await screen.findByText(new RegExp(CHECKING));
    expect(said.textContent).toContain("This page updates by itself.");
    expect(payButton().disabled).toBe(true);
    expect(shop.quotes.every((asked) => asked.holdToken === TOKEN)).toBe(true);

    shop.quote = (asked) => ({ ...totals(asked), ...settled(false) });
    await pass(30_000);
    await screen.findByText(NOT_PAID);
    await payable();
    expect(screen.queryByText(new RegExp(CHECKING))).toBeNull();
    expect(waitingList()).toEqual([]);
    await cartHolds(REM);
  });

  it("says that paying waits for the cart to be updated when it didn't go through and another item has sold", async () => {
    const shop = fakeShop();
    const warnings = [{ variationId: MIKU.variationId, code: "sold", message: "Miku figure has sold." }];
    shop.quote = (asked) => ({
      ...totals({ items: asked.items.filter((i) => i.variationId !== MIKU.variationId) }),
      warnings: asks(asked, MIKU) ? warnings : [],
      ...settled(false),
    });
    fillCart(REM, MIKU);
    waitOn(ORDER, REM);
    open();
    await screen.findByText(NOT_PAID_UPDATE_FIRST);
    expect(screen.queryByText(NOT_PAID)).toBeNull();
    expect(payButton().disabled).toBe(true);

    fireEvent.click(screen.getAllByRole("button", { name: "Update my cart" })[0]!);
    await screen.findByText(NOT_PAID);
    await payable();
  });

  it("shows the order once it went through, with nothing more to pay", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    waitOn(ORDER, REM);
    open();
    await confirmed();
    screen.getByText("Your earlier payment went through,");
    screen.getByText(/so there's nothing more to pay/);
    await cartHolds();
    expect(shop.payments).toBe(0);
    expect(holdProof()).toBeNull();
  });

  it("takes only what that order bought from the cart, and leads back to the rest", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...(asks(asked, REM) ? settled(true) : SILENT) });
    fillCart(REM, MIKU);
    waitOn(ORDER, REM);
    open();
    await confirmed();
    screen.getByText(/Another item is still in your cart and not paid yet/);
    await cartHolds(MIKU);

    fireEvent.click(screen.getByRole("link", { name: "Back to checkout" }));
    await payable();
    screen.getByText(MIKU.name);
    expect(screen.queryByText(REM.name)).toBeNull();
  });

  it("doesn't call an item unpaid while another payment for it is still being checked", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...(asks(asked, REM) ? settled(true) : STILL) });
    fillCart(REM, MIKU);
    waitOn(ORDER, REM);
    waitOn(150, MIKU);
    open();
    await confirmed();
    screen.getByText(/We're still checking your payment for another item in your cart, so please don't pay again for it yet/);
    expect(screen.queryByText(/not paid yet/)).toBeNull();
    expect(waitingList().map((w) => w.order)).toEqual([150]);
  });

  it("promises no packing for an order paid only after it had been cancelled", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...settled(true, { afterCancel: true }) });
    waitOn(ORDER, REM);
    open();
    await confirmed();
    screen.getByText(new RegExp(PAID_AFTER_CANCEL));
    expect(screen.queryByText(/packing it up/)).toBeNull();
  });

  it("claims neither way when the shop has nothing to say: it asks for a while, then says so and where to ask, with Pay still off", async () => {
    const shop = fakeShop();
    waitOn(ORDER, REM);
    open();
    await screen.findByText(new RegExp(CHECKING_HERE));
    expect(screen.queryByText(cantFindOut)).toBeNull();
    await pass(ASK_FOR_MS + 30_000);
    const said = await screen.findByText(cantFindOut);
    expect(said.textContent).toContain(`(order #${ORDER})`);
    expect(within(said).getByRole("link").getAttribute("href")).toMatch(/^mailto:/);
    expect(screen.queryByText(NOT_PAID)).toBeNull();
    await waitFor(() => expect(screen.queryByText("Updating totals…")).toBeNull());
    expect(payButton().disabled).toBe(true);

    // it may still go through: the page keeps asking, less often, and late news leads to the confirmation
    const asked = shop.quotes.length;
    await pass(120_000);
    expect(shop.quotes).toHaveLength(asked);
    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    await pass(180_000);
    await confirmed();
  });

  it("lets the buyer pay again, told of the risk, once the shop can't tell how the earlier payment ended", async () => {
    const shop = fakeShop();
    shop.order = NEXT_ORDER;
    shop.payment = () => json(200, { orderId: NEXT_ORDER, status: "paid" });
    waitOn(ORDER, REM);
    open();
    await screen.findByText(new RegExp(CHECKING_HERE));
    await pass(ASK_FOR_MS + 30_000);
    expect((await screen.findByText(cantFindOut)).textContent).toContain(PAY_AGAIN_RISK);
    fireEvent.click(screen.getByRole("button", { name: "Let me pay again" }));
    await payable();
    expect(screen.queryByText(cantFindOut)).toBeNull();
    fireEvent.click(payButton());
    await screen.findByRole("heading", { name: `Thank you! Order #${NEXT_ORDER}` });
    expect(shop.payments).toBe(1);
  });

  /** The shop's quotes say nothing by themselves (settled long ago, or a later order came since), only of the order named. */
  const saysOnlyOf = (state: OwnPayment["state"]) => (asked: Asked) => ({
    ...totals(asked),
    ...(asked.aboutOrder === ORDER
      ? {
          aboutOrder: {
            orderId: ORDER,
            state,
            status: state,
            items: [{ variationId: REM.variationId, quantity: 1 }],
          },
        }
      : {}),
  });

  it("shows the order it named once the shop says it was paid, however little a quote says by itself", async () => {
    const shop = fakeShop();
    shop.quote = saysOnlyOf("paid");
    waitOn(ORDER, REM);
    open();
    await confirmed();
    await cartHolds();
    expect(shop.payments).toBe(0);
  });

  it.each<[OwnPayment["state"], string]>([
    ["unpaid", NOT_PAID],
    ["refunded", REFUNDED],
  ])("opens Pay at once when the order it named turns out %s, and says so", async (state, words) => {
    const shop = fakeShop();
    shop.quote = saysOnlyOf(state);
    waitOn(ORDER, REM);
    open();
    await screen.findByText(words);
    await payable();
    await cartHolds(REM);
    expect(waitingList()).toEqual([]);
  });

  it("never offers to pay again while the order it named is still being checked", async () => {
    const shop = fakeShop();
    shop.quote = saysOnlyOf("checking");
    waitOn(ORDER, REM);
    open();
    await screen.findByText(new RegExp(CHECKING_HERE));
    await pass(ASK_FOR_MS + 60_000);
    screen.getByText(new RegExp(CHECKING_HERE));
    expect(screen.queryByRole("button", { name: "Let me pay again" })).toBeNull();
    expect(payButton().disabled).toBe(true);
  });

  it("stops at the press on Pay when the earlier payment turns out to have gone through", async () => {
    const shop = fakeShop();
    waitOn(ORDER, REM);
    open();
    await screen.findByText(new RegExp(CHECKING_HERE));
    await pass(ASK_FOR_MS + 30_000);
    fireEvent.click(await screen.findByRole("button", { name: "Let me pay again" }));
    await payable();
    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    fireEvent.click(payButton());
    await confirmed();
    expect(shop.payments).toBe(0);
    await cartHolds();
  });

  it("lets a cart of other items be paid while the earlier payment is still checked, and still hears how it ended", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...(asks(asked, REM) ? STILL : SILENT) });
    fillCart(MIKU);
    waitOn(ORDER, REM);
    open();
    await payable();
    expect(screen.queryByText(new RegExp(CHECKING))).toBeNull();
    expect(waitingList().map((w) => w.order)).toEqual([ORDER]);

    shop.quote = (asked) => ({ ...totals(asked), ...(asks(asked, REM) ? settled(true) : SILENT) });
    await pass(30_000);
    await confirmed();
    await cartHolds(MIKU);
  });

  it("tells a buyer who was signed out meanwhile to sign in again, and keeps Pay off for that item", async () => {
    fakeShop();
    holdAccount("hana@example.com");
    waitOn(ORDER, REM);
    open();
    await screen.findByText(new RegExp(SIGNED_OUT_WHILE_CHECKING.slice(0, 60)));
    screen.getByRole("button", { name: "Sign in again" });
    await waitFor(() => expect(screen.queryByText("Updating totals…")).toBeNull());
    expect(screen.queryByRole("button", { name: /^Place order/ })).toBeNull();
    expect(hiddenPayButton().disabled).toBe(true);
    expect(screen.queryByText(new RegExp(CHECK_ENDED.slice(0, 50)))).toBeNull();
  });

  it("follows a payment answered 504 from the press to its confirmation, without a second charge", async () => {
    const words = "We couldn't confirm your payment in time. Please don't pay again yet.";
    const shop = fakeShop();
    shop.payment = refusal(504, "PAYMENT_UNCONFIRMED", words);
    open();
    await payable();
    shop.quote = (asked) => ({ ...totals(asked), ...(shop.payments ? STILL : SILENT) });
    fireEvent.click(payButton());
    await screen.findByText(new RegExp(CHECKING));
    expect(payButton().disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(waitingList()).toEqual([{ order: ORDER, email: "hana@example.com", variationIds: [REM.variationId], code: null }]);

    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    await pass(30_000);
    await confirmed();
    expect(shop.payments).toBe(1);
  });
});

describe("Checkout, where the keyboard is when the page is loaded", () => {
  const payHeading = () => screen.getByRole("heading", { level: 2, name: /Payment$/ });
  const emailBox = () => screen.getByPlaceholderText("you@example.com");
  /** A shop whose first totals wait until `answer` is called, and then say that a payment is still being checked. */
  async function openWhileAsking() {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...STILL });
    const atOnce = shop.answer;
    let answer!: () => void;
    shop.answer = (asked) => new Promise((resolve) => (answer = () => resolve(atOnce(asked))));
    open();
    await waitFor(() => expect(shop.quotes).toHaveLength(1));
    shop.answer = atOnce;
    return () => answer();
  }

  it("starts at the Payment heading, without scrolling, while a payment this browser waits on is being checked", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    fakeShop();
    waitOn(ORDER, REM);
    open();
    await screen.findByText(new RegExp(CHECKING_HERE));
    expect(document.activeElement).toBe(payHeading());
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);

    // once only: the box the buyer goes to next keeps the keyboard, however often the page asks again
    act(() => emailBox().focus());
    await pass(61_000);
    screen.getByText(new RegExp(CHECKING_HERE));
    expect(document.activeElement).toBe(emailBox());
  });

  it("starts there too when only the shop's totals say that a payment is being checked", async () => {
    const answer = await openWhileAsking();
    expect(document.activeElement).toBe(document.body);
    answer();
    await screen.findByText(new RegExp(CHECKING));
    await waitFor(() => expect(document.activeElement).toBe(payHeading()));
  });

  it("leaves the keyboard in the box the buyer is using when that news comes", async () => {
    const answer = await openWhileAsking();
    act(() => emailBox().focus());
    answer();
    await screen.findByText(new RegExp(CHECKING));
    await pass(1000);
    expect(document.activeElement).toBe(emailBox());
  });

  it.each<[string, () => void]>([
    ["pressed a key", () => fireEvent.keyDown(document.body, { key: "PageDown" })],
    ["clicked", () => fireEvent.click(document.body)],
    ["scrolled", () => fireEvent.wheel(document.body)],
  ])("stays where it is when the buyer has %s before that news comes", async (_what, buyerActs) => {
    const answer = await openWhileAsking();
    buyerActs();
    answer();
    await screen.findByText(new RegExp(CHECKING));
    await pass(1000);
    expect(document.activeElement).toBe(document.body);
  });

  it("stays at the top of the page on a normal load, also when a check begins later", async () => {
    const shop = fakeShop();
    open();
    await payable();
    expect(document.activeElement).toBe(document.body);
    shop.quote = (asked) => ({ ...totals(asked), ...STILL });
    await act(() => queryClient.invalidateQueries({ queryKey: ["cart"] }));
    await screen.findByText(new RegExp(CHECKING));
    await pass(1000);
    expect(document.activeElement).toBe(document.body);
  });

  it("is left to the site's own page change when checkout is opened from inside the shop", async () => {
    fakeShop();
    waitOn(ORDER, REM);
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route path="/" element={<Link to="/checkout">To checkout</Link>} />
            <Route path="/checkout" element={<Checkout />} />
          </Routes>
          <RouteAnnouncer />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("link", { name: "To checkout" }));
    await screen.findByText(new RegExp(CHECKING_HERE));
    await pass(1000);
    expect(document.activeElement).not.toBe(payHeading());
  });
});

describe("Checkout, on news of an earlier payment beside another payment, Buy now or an empty cart", () => {
  /** A shop asked to check REM's payment; `settle` gives its news, and resolves once the page has asked and been answered. */
  function checkingRem(provider: Provider = "test") {
    const shop = fakeShop(provider);
    shop.order = NEXT_ORDER;
    let rem = STILL;
    shop.quote = (asked) => ({ ...totals(asked), ...(asks(asked, REM) ? rem : SILENT) });
    waitOn(ORDER, REM);
    const settle = async (paid: boolean) => {
      rem = settled(paid);
      const before = shop.quotes.length;
      await pass(31_000);
      await waitFor(() => expect(shop.quotes.slice(before).some((asked) => asks(asked, REM))).toBe(true));
      await pass(1000);
    };
    return { shop, settle };
  }
  const thanked = () => screen.queryByRole("heading", { name: /^Thank you!/ });

  it("waits until the payment under way has answered, and then keeps both apart", async () => {
    const { shop, settle } = checkingRem();
    let answer!: (r: Response) => void;
    shop.payment = () => new Promise((resolve) => (answer = resolve));
    fillCart(MIKU);
    open();
    await payable();
    fireEvent.click(payButton());
    await waitFor(() => expect(shop.payments).toBe(1));
    await settle(true);
    expect(thanked()).toBeNull();

    answer(refusal(504, "PAYMENT_UNCONFIRMED", "We couldn't confirm your payment.")());
    await confirmed();
    screen.getByText(/We're still checking your payment for another item/);
    expect(screen.queryByText(/not paid yet/)).toBeNull();
    expect(waitingList().map((w) => w.order)).toEqual([NEXT_ORDER]);
  });

  it("waits while a PayPal window is open, and is told once it is closed", async () => {
    const { settle } = checkingRem("paypal");
    paypalStaysOpen = true;
    fillCart(MIKU);
    open();
    await payable();
    fireEvent.click(payButton());
    await settle(true);
    expect(thanked()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close PayPal" }));
    await confirmed();
  });

  it("takes what it bought out of the cart while the buyer is on Buy now", async () => {
    const { settle } = checkingRem();
    fillCart(REM, ASUKA);
    fill(BUY_NOW, [MIKU]);
    open("/checkout/now");
    await payable();
    await settle(true);
    await confirmed();
    screen.getByText(/Another item is still in your cart and not paid yet/);
    await cartHolds(ASUKA);
    expect(listed(BUY_NOW)).toEqual([MIKU.variationId]);
  });

  it("is said on the empty cart: being checked, then how it ended", async () => {
    const { settle } = checkingRem();
    fillCart();
    open();
    await screen.findByText(/We're still checking whether your earlier payment went through/);
    await settle(false);
    await screen.findByText(/Your earlier payment didn't go through, so you haven't been charged\./);
    expect(screen.queryByText(/still checking/)).toBeNull();
    expect(waitingList()).toEqual([]);
  });
});

describe("Checkout, after a payment is refused", () => {
  const SOLD = "Sorry, an item in your order has just sold.";
  const sold = (asked: Asked) => ({
    ...totals(asked),
    warnings: [{ variationId: REM.variationId, code: "sold", message: "Rem figure has sold." }],
  });

  /** Opens checkout and presses Pay; from the payment on, the shop's totals are `after`. */
  async function payAndBeRefused(provider: Provider, payment: () => Response, after: (asked: Asked) => object) {
    const shop = fakeShop(provider);
    const before = shop.quote;
    shop.quote = (asked) => (shop.payments ? after(asked) : before(asked));
    shop.payment = payment;
    open();
    await payable();
    await screen.findByText("$58.99 CAD", { selector: ".co-row--total span" });
    fireEvent.click(payButton());
    await waitFor(() => expect(shop.payments).toBe(1));
    return shop;
  }

  it.each<Provider>(["square", "paypal", "test"])("asks for the totals again at once when an item sold (%s)", async (provider) => {
    await payAndBeRefused(provider, refusal(409, "ORDER_EXPIRED", SOLD), sold);
    await screen.findByText(SOLD);
    // the fresh totals say what sold: by the Pay button, with the way forward, and in the order summary
    const byPay = await waitFor(() => {
      const box = screen.getAllByRole("alert").find((a) => a.textContent?.includes("Rem figure has sold."));
      if (!box) throw new Error("no cart warning by the Pay button yet");
      return box;
    });
    within(byPay).getByRole("button", { name: "Update my cart" });
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain(SOLD);
    expect(screen.getAllByText("Rem figure has sold.")).toHaveLength(2);
    // the folded summary is marked, not opened: on a phone, opening it would push Pay off the screen
    const toggle = screen.getByRole("button", { name: /order summary/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    within(toggle).getByRole("img", { name: "Needs your attention" });
    // the summary's own "Update my cart" ends the refusal as the one by Pay does
    const inSummary = screen.getAllByRole("button", { name: "Update my cart" }).find((b) => !byPay.contains(b));
    fireEvent.click(inSummary!);
    await waitFor(() => expect(screen.queryByText(SOLD)).toBeNull());
  });

  it("takes a code off that another buyer has just used up, and shows the total without it", async () => {
    const usedUp = "The code ONCE1 has just been used up.";
    const shop = fakeShop();
    shop.quote = (asked) => {
      const plain = totals(asked);
      if (!asked.discountCode) return plain;
      if (shop.payments) return { ...plain, discountMessage: "That code has been used up." };
      return { ...plain, discount: { code: "ONCE1", label: "$10 off" }, discountCents: 1000, totalCents: plain.totalCents - 1000 };
    };
    shop.payment = refusal(409, "DISCOUNT_USED_UP", usedUp);
    rememberCode("ONCE1");
    open();
    await payable();
    await screen.findByText("$48.99 CAD", { selector: ".co-row--total span" });
    fireEvent.click(payButton());
    await screen.findByText(usedUp);
    await screen.findByText("That code has been used up.");
    await screen.findByText("$58.99 CAD", { selector: ".co-row--total span" });
    await waitFor(() => expect(shop.quotes.at(-1)).not.toHaveProperty("discountCode"));
  });

  it.each<[string, () => Response]>([
    [
      "the connection dropped",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
    ["the provider failed", refusal(502, "PROVIDER_ERROR", "Square didn't answer.")],
  ])("asks again when nobody knows whether money moved, so Pay goes off if it is being checked: %s", async (_why, payment) => {
    await payAndBeRefused("square", payment, (asked) => ({ ...totals(asked), ...STILL }));
    await screen.findByText(new RegExp(CHECKING));
    expect(payButton().disabled).toBe(true);
  });

  it("makes no order and no charge when the card form hands over no card", async () => {
    const shop = fakeShop("square");
    const why = "Your bank's check wasn't completed, so you haven't been charged.";
    cardAnswers = () => Promise.reject(new Error(why));
    open();
    await payable();
    fireEvent.click(payButton());
    await screen.findByText(why);
    await payable();
    expect(shop.sent.map((s) => s.path)).not.toContain("/checkout/intent");
    expect(shop.payments).toBe(0);
  });

  it("leaves the totals as they are after a declined card", async () => {
    const shop = await payAndBeRefused("square", refusal(402, "PAYMENT_DECLINED", "Your card was declined."), sold);
    expect((await screen.findByRole("alert")).textContent).toBe("Your card was declined.");
    const asked = shop.quotes.length;
    await pass(30_000);
    expect(shop.quotes).toHaveLength(asked);
    expect(payButton().disabled).toBe(false);
  });
});

describe("Checkout, while a charge is under way and when its answer is lost", () => {
  const dropped = (): Response => {
    throw new TypeError("Failed to fetch");
  };
  const declined = refusal(402, "PAYMENT_DECLINED", "Your card was declined.");

  /** A shop that charges when `answer` is called: until then the charge is under way, and its quotes say so once it has the request. */
  async function pressPay(provider: Provider = "test", path?: string) {
    const shop = fakeShop(provider);
    let respond!: (r: () => Response) => void;
    shop.payment = () => new Promise<() => Response>((resolve) => (respond = resolve)).then((r) => r());
    shop.quote = (asked) => ({ ...totals(asked), ...(shop.payments && asks(asked, REM) ? STILL : SILENT) });
    const page = open(path);
    await payable();
    fireEvent.click(payButton());
    await waitFor(() => expect(shop.payments).toBe(1));
    /** The charge ends: what its answer is, and what the shop's quotes about its item say from then on. */
    const answer = async (response: () => Response, news: PaymentNews | null) => {
      shop.quote = (asked) => {
        if (!news) throw new TypeError("Failed to fetch");
        return { ...totals(asked), ...(asks(asked, REM) ? news : SILENT) };
      };
      respond(response);
      await pass(100);
    };
    return { shop, page, answer };
  }
  /** The news of an order that bought one of each. */
  const both = settled(true, {
    items: [REM, MIKU].map(({ variationId }) => ({ variationId, quantity: 1 })),
  });
  const paidAnswer = () => json(200, { orderId: ORDER, status: "paid" });

  it("says nothing new and asks nothing more during an ordinary purchase", async () => {
    const { shop, answer } = await pressPay();
    const asked = shop.quotes.length;
    await pass(5000);
    expect(shop.quotes).toHaveLength(asked);
    expect(screen.queryByText(/earlier payment|still checking/)).toBeNull();
    await answer(paidAnswer, SILENT);
    await confirmed();
    expect(shop.quotes).toHaveLength(asked);
    expect(screen.queryByText(/earlier payment/)).toBeNull();
    expect(waitingList()).toEqual([]);
    expect(holdProof()).toBeNull();
    await cartHolds();
  });

  it("turns PayPal's buttons off, and says so, while the approved payment is being taken", async () => {
    const { answer } = await pressPay("paypal");
    await screen.findByText("Processing your payment…");
    expect(payButton().disabled).toBe(true);
    expect(screen.queryByText(/earlier payment/)).toBeNull();
    await answer(declined, SILENT);
    await screen.findByText("Your card was declined.");
    await payable();
    expect(screen.queryByText("Processing your payment…")).toBeNull();
  });

  it("after Back and Forward, offers no Pay for it and leads to its confirmation as soon as it is paid", async () => {
    fill(BUY_NOW, [REM]);
    fillCart(MIKU);
    const { shop, page, answer } = await pressPay("test", "/checkout/now");
    page.unmount();
    open("/checkout/now");
    await screen.findByText(new RegExp(CHECKING));
    expect(payButton().disabled).toBe(true);
    await answer(paidAnswer, settled(true));
    await confirmed();
    expect(shop.payments).toBe(1);
    await waitFor(() => expect(listed(BUY_NOW)).toEqual([]));
    expect(inCart()).toEqual([MIKU.variationId]);
  });

  it("answered while the buyer is elsewhere in the shop: leaves that page alone, and the next checkout shows the order", async () => {
    const { shop, page, answer } = await pressPay();
    page.unmount();
    window.history.replaceState(null, "", "/product/rem");
    await answer(paidAnswer, settled(true));
    expect(window.location.pathname).toBe("/product/rem");
    open();
    await confirmed();
    expect(shop.payments).toBe(1);
    await cartHolds();
  });

  const quantities = () => (JSON.parse(localStorage.getItem(CART)!) as CartLine[]).map((l) => [l.variationId, l.quantity]);

  it("paid after the buyer left the page: leaves the cart at once, and only once", async () => {
    fillCart(REM, MIKU);
    const { page, answer } = await pressPay();
    page.unmount();
    const shopPage = renderHook(() => useCart()); // the shop page open now
    act(() => shopPage.result.current.setQty(MIKU.variationId, 3));
    await answer(paidAnswer, null);
    expect(quantities()).toEqual([[MIKU.variationId, 2]]);
    expect(shopPage.result.current.count).toBe(2);

    // wanting another one: the confirmation, whenever it comes, takes nothing more
    fillCart(MIKU, REM);
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...(asks(asked, REM) ? both : SILENT) });
    open();
    await confirmed();
    expect(quantities()).toEqual([
      [MIKU.variationId, 1],
      [REM.variationId, 1],
    ]);
  });

  it("is taken out once when two tabs hear that the same payment went through", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    fillCart(REM);
    const extra = renderHook(() => useCart());
    act(() => extra.result.current.setQty(REM.variationId, 3));
    // the second round stands for the other tab: it still waits on the order, and shares the cart
    for (const tab of ["first", "second"]) {
      waitOn(ORDER, REM);
      const page = open();
      await confirmed();
      expect(quantities(), tab).toEqual([[REM.variationId, 2]]);
      page.unmount();
      queryClient.clear();
    }
  });

  it("is not taken out again by its own answer when the page open now heard of it first", async () => {
    const { shop, page, answer } = await pressPay();
    page.unmount();
    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    open();
    await confirmed();
    await cartHolds();
    fillCart(REM);
    await answer(paidAnswer, settled(true));
    expect(inCart()).toEqual([REM.variationId]);
  });

  it("declined after the buyer left the page: leaves the cart as it was", async () => {
    const { page, answer } = await pressPay();
    page.unmount();
    await answer(declined, settled(false));
    expect(inCart()).toEqual([REM.variationId]);
  });

  it("refused after the buyer left the page: the page open now says so, or simply opens Pay when no payment was made", async () => {
    const first = await pressPay();
    first.page.unmount();
    const second = open();
    await screen.findByText(new RegExp(CHECKING));
    await first.answer(declined, settled(false));
    await screen.findByText(NOT_PAID);
    await payable();
    second.unmount();
    queryClient.clear();

    const next = await pressPay();
    next.page.unmount();
    open();
    await screen.findByText(new RegExp(CHECKING));
    await next.answer(refusal(409, "ORDER_EXPIRED", "It has just sold."), SILENT);
    await payable();
    expect(waitingList()).toEqual([]);
  });

  it("charges nothing when the buyer leaves before the charge is asked for", async () => {
    const shop = fakeShop("square");
    const page = open();
    await payable();
    fireEvent.click(payButton());
    page.unmount();
    await pass(1000);
    expect(shop.payments).toBe(0);
  });

  it.each<[string, Provider, () => Response]>([
    ["the connection dropped", "square", dropped],
    ["the connection dropped", "paypal", dropped],
    ["a proxy answered 502", "square", () => new Response("Bad gateway", { status: 502 })],
    ["the answer was cut off", "test", () => new Response('{"orderId":', { status: 200 })],
    ["the provider had not completed it", "square", refusal(402, "", "Square did not complete this payment.")],
  ])("waits for the shop's word, with Pay off, when %s (%s)", async (_why, provider, response) => {
    const { shop, answer } = await pressPay(provider);
    await answer(response, null); // the totals can't be asked for either
    await screen.findByText(new RegExp(CHARGE_ANSWER_LOST));
    expect(payButton().disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    await pass(60_000);
    expect(payButton().disabled).toBe(true);

    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    await pass(30_000);
    await confirmed();
    expect(shop.payments).toBe(1);
  });

  it("keeps Pay off for the item when it is removed and put back after its answer was lost", async () => {
    const { answer } = await pressPay();
    await answer(dropped, null);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await cartHolds();
    expect(holdProof()).toBe(TOKEN);
    cleanup();
    fillCart(REM);
    open();
    await screen.findByText(new RegExp(CHECKING_HERE));
    expect(payButton().disabled).toBe(true);
  });

  it("remembers the charge when a guest signs in during it and its answer is lost", async () => {
    const { shop, answer } = await pressPay();
    signedInAs("hana@example.com");
    await answer(dropped, STILL);
    await screen.findByText(new RegExp(CHECKING));
    expect(payButton().disabled).toBe(true);
    const asked = shop.quotes.length;
    shop.quote = (about) => ({ ...totals(about), ...settled(true) });
    await pass(30_000);
    await confirmed();
    expect(shop.quotes[asked]!.holdToken).toBe(TOKEN);
    signedInAs("");
  });

  it("remembers the charge when the sign-in is lost with its answer, until the buyer signs in again", async () => {
    signedInAs("hana@example.com");
    const { answer } = await pressPay();
    await answer(dropped, SILENT);
    signedInAs("");
    await screen.findByText(new RegExp(SIGNED_OUT_WHILE_CHECKING.slice(0, 60)));
    expect(hiddenPayButton().disabled).toBe(true);
    await answer(dropped, settled(true));
    signedInAs("hana@example.com");
    await confirmed();
    signedInAs("");
  });

  it("puts the keyboard on the way back in when the sign-in is lost, and brings Pay back once the check has ended", async () => {
    signedInAs("hana@example.com");
    const { answer } = await pressPay();
    await answer(dropped, SILENT);
    signedInAs("");
    const signIn = await screen.findByRole("button", { name: "Sign in again" });
    await waitFor(() => expect(document.activeElement).toBe(signIn));
    fireEvent.click(signIn);
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "Sign in again" }));

    await answer(dropped, settled(false));
    signedInAs("hana@example.com");
    await screen.findByText(NOT_PAID);
    await payable();
    signedInAs("");
  });

  it("never calls what that payment holds sold, signed in or out, and leaves it alone when the rest of the cart is updated", async () => {
    signedInAs("hana@example.com");
    fillCart(REM, MIKU);
    const shop = fakeShop();
    shop.quote = (asked) => ({
      ...totals({ items: [] }),
      warnings: [REM, MIKU].filter((i) => asks(asked, i)).map((i) => ({ ...i, code: "sold", message: `${i.name} has sold.` })),
      ...(getSession() ? STILL : SILENT),
    });
    holdAccount("hana@example.com");
    waitOn(ORDER, REM);
    open();
    await screen.findByText(new RegExp(CHECKING));
    await screen.findByText("Miku figure has sold.");
    expect(screen.queryByText("Rem figure has sold.")).toBeNull();

    signedInAs("");
    await screen.findByText(new RegExp(SIGNED_OUT_WHILE_CHECKING.slice(0, 60)));
    await screen.findByText("Miku figure has sold.");
    expect(screen.queryByText("Rem figure has sold.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Update my cart" }));
    await cartHolds(REM);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Update my cart" })).toBeNull());
  });

  it("still leads back in from the empty cart after the sign-in was lost, and then shows the order", async () => {
    signedInAs("hana@example.com");
    const { answer } = await pressPay();
    await answer(dropped, SILENT);
    signedInAs("");
    await screen.findByText(new RegExp(SIGNED_OUT_WHILE_CHECKING.slice(0, 60)));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await screen.findByText(new RegExp(SIGNED_OUT_EMPTY));
    fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "Sign in again" }));

    await answer(dropped, settled(true));
    signedInAs("hana@example.com");
    await confirmed();
    signedInAs("");
  });

  it("never calls an item not paid yet when its own charge has just lost its answer", async () => {
    fillCart(MIKU);
    const shop = fakeShop();
    waitOn(ORDER, REM);
    shop.order = NEXT_ORDER;
    shop.quote = (asked) => ({ ...totals(asked), ...(asks(asked, REM) ? STILL : SILENT) });
    let drop!: () => void;
    shop.payment = () => new Promise<Response>((_, reject) => (drop = () => reject(new TypeError("Failed to fetch"))));
    open();
    await payable();
    fireEvent.click(payButton());
    await waitFor(() => expect(shop.payments).toBe(1));
    shop.quote = (asked) => ({ ...totals(asked), ...(asks(asked, REM) ? settled(true) : SILENT) });
    await pass(31_000);
    drop();
    await confirmed();
    screen.getByText(/We're still checking your payment for another item/);
    expect(screen.queryByText(/not paid yet/)).toBeNull();
  });

  it("keeps a decline on screen, with Pay on, when the cart was changed while the card was being charged", async () => {
    const { answer } = await pressPay("square");
    fireEvent.click(screen.getByRole("button", { name: "Increase" }));
    await pass(1000);
    await answer(declined, settled(false));
    expect((await screen.findByRole("alert")).textContent).toBe("Your card was declined.");
    await payable();
    screen.getByText("Your card was declined.");
    expect(screen.queryByText(new RegExp(CHECKING))).toBeNull();
  });

  it("takes only what it bought when the quantity was raised while the PayPal window was open", async () => {
    paypalStaysOpen = true;
    const shop = fakeShop("paypal");
    open();
    await payable();
    fireEvent.click(payButton());
    await waitFor(() => expect(shop.quotes).toHaveLength(2));
    await pass(100);
    fireEvent.click(screen.getByRole("button", { name: "Increase" }));
    await pass(1000);
    await act(() => approvePayPal());
    await confirmed();
    await waitFor(() => expect(JSON.parse(localStorage.getItem(CART)!)).toMatchObject([{ variationId: REM.variationId, quantity: 1 }]));
  });
});

/** What the buyer types over the email in the form. */
const typeEmail = (value: string) => fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value } });
const total = (dollars: string) => screen.findByText(`$${dollars} CAD`, { selector: ".co-row--total span" });

describe("Checkout, left open while another tab changes the cart", () => {
  /** Another tab leaves these items in the list, and the browser tells this one. */
  const otherTabLeaves = (key: string, ...items: (typeof REM)[]) =>
    act(() => {
      fill(key, items);
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });

  it("no longer lists, or offers Pay for, an item another tab has paid for", async () => {
    const shop = fakeShop();
    fillCart(REM, MIKU);
    open();
    await payable();
    otherTabLeaves(CART, MIKU);
    expect(screen.queryByText(REM.name)).toBeNull();
    await total("38.99");
    await payable();
    otherTabLeaves(CART);
    screen.getByRole("heading", { name: "Your cart is empty" });
    expect(screen.queryByRole("button", { name: /^Place order/ })).toBeNull();
    expect(shop.payments).toBe(0);
  });

  /** Another tab's "Buy now" order of this item is paid. */
  const otherTabOrders = (item: typeof REM, orderId = 900) =>
    act(() => {
      const key = "spinhobby-buy-now-taken";
      localStorage.setItem(key, JSON.stringify([{ orderId, items: [{ variationId: item.variationId, quantity: 1 }] }]));
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });

  it("stays a Buy now of its own item, and buys that, when another tab presses Buy now on something else and orders it", async () => {
    const shop = fakeShop();
    fillCart(ASUKA);
    fill(BUY_NOW, [REM]);
    open("/checkout/now");
    await payable();
    act(() => {
      localStorage.setItem(BUY_NOW, JSON.stringify([{ ...savedLines(BUY_NOW)[0], ...MIKU }]));
      window.dispatchEvent(new StorageEvent("storage", { key: BUY_NOW }));
    });
    otherTabOrders(MIKU);
    await pass(1000);
    screen.getByText(REM.name);
    expect(screen.queryByText(MIKU.name)).toBeNull();
    await payable();
    fireEvent.click(payButton());
    await confirmed();
    expect(shop.quotes.every((asked) => asks(asked, REM) && asked.items.length === 1)).toBe(true);
    expect(inCart()).toEqual([ASUKA.variationId]);
  });

  it("says a Buy now item was ordered in another tab, and doesn't turn into a checkout of the cart", async () => {
    const shop = fakeShop();
    fillCart(MIKU);
    fill(BUY_NOW, [REM]);
    const page = open("/checkout/now");
    await payable();
    otherTabOrders(REM);
    screen.getByRole("heading", { name: "You've already ordered this item" });
    expect(screen.queryByText(MIKU.name)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Place order/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Check out your cart" }).getAttribute("href")).toBe("/checkout");
    page.unmount();
    open("/checkout/now"); // a reload says the same
    screen.getByRole("heading", { name: "You've already ordered this item" });
    expect(shop.payments).toBe(0);
  });

  it("keeps a Buy now item an earlier version saved for every tab, and leaves it alone on the cart's checkout", async () => {
    fakeShop();
    fillCart(MIKU);
    fill(BUY_NOW, [REM]);
    localStorage.setItem(BUY_NOW, sessionStorage.getItem(BUY_NOW)!);
    sessionStorage.removeItem(BUY_NOW);
    const cartPage = open();
    await payable();
    expect(localStorage.getItem(BUY_NOW)).not.toBeNull();
    cartPage.unmount();
    open("/checkout/now");
    await payable();
    screen.getByText(REM.name);
    expect(screen.queryByText(MIKU.name)).toBeNull();
    expect(localStorage.getItem(BUY_NOW)).toBeNull();
  });

  it("leads to the cart's checkout when the Buy now item is removed on the page", async () => {
    fakeShop();
    fillCart(MIKU);
    fill(BUY_NOW, [REM]);
    open("/checkout/now");
    await payable();
    fireEvent.click(screen.getByRole("button", { name: "Decrease" }));
    await screen.findByText(MIKU.name);
    expect(screen.queryByText(REM.name)).toBeNull();
  });

  it("takes its Buy now item out on late news of its own order, though another tab heard of that order first", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    fillCart(MIKU);
    fill(BUY_NOW, [REM]);
    keepHold(TOKEN, ORDER);
    markWaiting({ order: ORDER, variationIds: [REM.variationId], code: null, buyNow: true });
    noteTakenOut(ORDER);
    open("/checkout/now");
    await confirmed();
    expect(listed(BUY_NOW)).toEqual([]);
    expect(inCart()).toEqual([MIKU.variationId]);
  });

  it("ends on its own confirmation when the list empties during its own charge", async () => {
    fill(BUY_NOW, [REM]);
    for (const [path, empty] of [
      ["/checkout", () => otherTabLeaves(CART)],
      ["/checkout/now", () => otherTabOrders(REM)],
    ] as const) {
      const shop = fakeShop();
      let answer!: () => void;
      shop.payment = () => new Promise((resolve) => (answer = () => resolve(json(200, { orderId: ORDER, status: "paid" }))));
      const page = open(path);
      await payable();
      fireEvent.click(payButton());
      await waitFor(() => expect(shop.payments).toBe(1));
      empty();
      await pass(1000);
      expect(screen.queryByText("Your cart is empty")).toBeNull();
      expect(screen.queryByText("You've already ordered this item")).toBeNull();
      act(answer);
      await confirmed();
      page.unmount();
      queryClient.clear();
    }
  });

  it("keeps an open PayPal window, and its proof, until that payment has answered", async () => {
    paypalStaysOpen = true;
    const shop = fakeShop("paypal");
    open();
    await payable();
    fireEvent.click(payButton());
    await waitFor(() => expect(holdProof()).toBe(TOKEN));
    await pass(100);
    otherTabLeaves(CART);
    await pass(1000);
    expect(payButton().disabled).toBe(true);
    expect(holdProof()).toBe(TOKEN);
    await act(() => approvePayPal());
    await confirmed();
    expect(shop.payments).toBe(1);
  });

  it("makes no order for an item that left the cart after Pay was pressed", async () => {
    const shop = fakeShop();
    fillCart(REM, MIKU);
    open();
    await payable();
    fireEvent.click(payButton());
    otherTabLeaves(CART, MIKU);
    expect((await screen.findByRole("alert")).textContent).toBe("Your cart changed. Check the new total, then pay again.");
    expect(shop.payments).toBe(0);
    expect(holdProof()).toBeNull();
    await payable();
  });
});

describe("Checkout, while another tab of the browser pays or waits for its answer", () => {
  const OTHER_TOKEN = "o".repeat(43);
  const OTHERS: WaitingOn = { order: ORDER, variationIds: [REM.variationId], code: null, email: "other@example.com" };
  const WAITS = "spinhobby-checkout-waiting";

  /** Runs `change` as another tab: with none of what this tab keeps, and the browser then tells this one. */
  const inOtherTab = (change: () => void) =>
    act(() => {
      const mine = Object.entries({ ...sessionStorage });
      const oldValue = localStorage.getItem(WAITS);
      sessionStorage.clear();
      change();
      sessionStorage.clear();
      for (const [key, value] of mine) sessionStorage.setItem(key, value);
      window.dispatchEvent(new StorageEvent("storage", { key: WAITS, oldValue, newValue: localStorage.getItem(WAITS) }));
    });
  const otherTabCharges = (on = OTHERS) =>
    inOtherTab(() => {
      holdAccount(getSession()?.user.email ?? "");
      keepHold(OTHER_TOKEN, on.order, on);
      markWaiting(on);
    });
  /** The other tab's payment is answered: its order's items leave the shared cart, and it waits no longer. */
  const otherTabPaid = (...left: (typeof REM)[]) => {
    act(() => {
      fillCart(...left);
      noteTakenOut(ORDER);
      window.dispatchEvent(new StorageEvent("storage", { key: CART }));
    });
    inOtherTab(() => orderPaid(ORDER, OTHERS.variationIds));
  };
  /** How the shop says that order stands, to whoever names it with its proof; its quotes by themselves say nothing of it. */
  const stands = (state: OwnPayment["state"]) => (asked: Asked) => ({
    ...totals(asked),
    aboutOrder:
      asked.aboutOrder === ORDER && asked.holdToken === OTHER_TOKEN
        ? { orderId: ORDER, state, status: state, items: [{ variationId: REM.variationId, quantity: 1 }] }
        : null,
  });

  it("holds Pay from the moment the other tab pays until it is told the payment didn't go through", async () => {
    const shop = fakeShop();
    open();
    await payable();
    shop.quote = stands("checking");
    otherTabCharges();
    screen.getByText(new RegExp(CHECKING_HERE));
    expect(payButton().disabled).toBe(true);
    await pass(60_000);
    expect(payButton().disabled).toBe(true);

    shop.quote = stands("unpaid");
    inOtherTab(() => stopWaiting(OTHERS));
    await payable();
    await screen.findByText(NOT_PAID);
    expect(screen.queryByText(new RegExp(CHECKING_HERE))).toBeNull();
    expect(shop.payments).toBe(0);
  });

  it("brings Pay back without a word when the other tab's card was simply declined", async () => {
    const shop = fakeShop();
    open();
    await payable();
    otherTabCharges();
    inOtherTab(() => stopWaiting(OTHERS));
    await payable();
    await pass(1000);
    expect(screen.queryByText(/earlier payment/)).toBeNull();
    expect(shop.payments).toBe(0);
  });

  it("opened after the tab that paid was closed: says what that one said, then shows the order", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...(asked.holdToken === OTHER_TOKEN ? STILL : SILENT) });
    otherTabCharges();
    open();
    await screen.findByText(new RegExp(CHECKING));
    expect(payButton().disabled).toBe(true);
    shop.quote = stands("paid");
    await pass(30_000);
    await confirmed();
    await cartHolds();
    expect(waitingList()).toEqual([]);
    expect(placedEmail(ORDER)).toBe("other@example.com");
    expect(shop.payments).toBe(0);
  });

  it.each([
    ["a guest", ""],
    ["a signed-in buyer", "hana@example.com"],
  ])("shows %s the order once the other tab's payment went through, though the shop's quotes never speak of it", async (_who, account) => {
    signedInAs(account);
    const shop = fakeShop();
    open();
    await payable();
    shop.quote = stands("checking");
    otherTabCharges();
    await pass(1000);
    shop.quote = stands("paid");
    otherTabPaid();
    await confirmed();
    expect(screen.queryByText(/still checking|couldn't find out|no longer checking/)).toBeNull();
    expect(placedEmail(ORDER)).toBe("other@example.com");
    signedInAs("");
  });

  it("drops an answer asked for before the other tab heard how its payment ended", async () => {
    const shop = fakeShop();
    let late!: () => void;
    open();
    await payable();
    otherTabCharges();
    await pass(1000);
    const asking = shop.quotes.length;
    const answer = shop.answer;
    shop.answer = (asked) => new Promise((resolve) => (late = () => resolve(json(200, { ...totals(asked), ...STILL }))));
    await pass(30_000);
    expect(shop.quotes.length).toBeGreaterThan(asking);
    shop.answer = answer;
    inOtherTab(() => stopWaiting(OTHERS));
    late();
    await payable();
    expect(waitingList()).toEqual([]);
    expect(screen.queryByText(new RegExp(CHECKING))).toBeNull();
  });

  it("opened after that tab was closed, may pay again like the first one could, and still hears that the first payment went through", async () => {
    const shop = fakeShop();
    otherTabCharges();
    open();
    await screen.findByText(new RegExp(CHECKING_HERE));
    await pass(ASK_FOR_MS + 30_000);
    fireEvent.click(await screen.findByRole("button", { name: "Let me pay again" }));
    await payable();
    // the first checkout is let go with its own proof, so it doesn't hold the item against its buyer
    expect(shop.quotes.at(-1)!.holdToken).toBe(OTHER_TOKEN);
    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    fireEvent.click(payButton());
    await confirmed();
    expect(shop.payments).toBe(0);
  });

  it("leaves a Buy now of another item as it is, and says beside it that the other tab's payment went through", async () => {
    const shop = fakeShop();
    fill(BUY_NOW, [MIKU]);
    otherTabCharges();
    open("/checkout/now");
    await payable();
    shop.quote = stands("paid");
    await pass(30_000);
    expect((await screen.findByText(new RegExp(PAID_BESIDE))).querySelector("a")!.getAttribute("href")).toBe(
      `/checkout/success?order=${ORDER}`,
    );
    screen.getByText(MIKU.name);
    await payable();
    await cartHolds();
  });

  it("asks for no second payment when the other tab's began after Pay was pressed here", async () => {
    const shop = fakeShop();
    open();
    await payable();
    fireEvent.click(payButton());
    otherTabCharges();
    await screen.findByText(new RegExp(CHECKING_HERE));
    expect(payButton().disabled).toBe(true);
    expect(shop.payments).toBe(0);
    expect(waitingList().map((w) => w.order)).toEqual([ORDER]);
  });

  it("doesn't take the payment of a PayPal window approved while the other tab pays for the same item", async () => {
    paypalStaysOpen = true;
    const shop = fakeShop("paypal");
    shop.order = NEXT_ORDER;
    open();
    await payable();
    fireEvent.click(payButton());
    await waitFor(() => expect(holdProof()).toBe(TOKEN));
    await pass(100);
    otherTabCharges();
    await act(() => approvePayPal());
    await screen.findByText(new RegExp(CHECKING_HERE));
    expect(shop.payments).toBe(0);
  });

  it("doesn't take the payment of a PayPal window approved after the other tab paid for the same item, and shows that order", async () => {
    paypalStaysOpen = true;
    const shop = fakeShop("paypal");
    shop.order = NEXT_ORDER;
    open();
    await payable();
    fireEvent.click(payButton());
    await waitFor(() => expect(holdProof()).toBe(TOKEN));
    await pass(100);
    shop.quote = stands("paid");
    otherTabCharges();
    otherTabPaid();
    await pass(1000);
    await act(() => approvePayPal());
    await confirmed();
    expect(shop.payments).toBe(0);
  });

  it("takes the order's items out of the cart once when another tab heard it was paid before this one's own answer", async () => {
    const shop = fakeShop();
    let answer!: (r: Response) => void;
    shop.payment = () => new Promise((resolve) => (answer = resolve));
    open();
    await payable();
    fireEvent.click(payButton());
    await waitFor(() => expect(shop.payments).toBe(1));
    otherTabPaid(REM); // another one of the same item is wanted
    answer(json(200, { orderId: ORDER, status: "paid" }));
    await confirmed();
    expect(inCart()).toEqual([REM.variationId]);
  });
});

describe("Checkout, with a free-shipping code", () => {
  const CODE = "SHIPFREE";
  const option = (service: string, cents: number, fullCents: number) => ({
    id: `spin-hobby:${service.toLowerCase()}`,
    carrier: "Spin Hobby",
    service,
    cents,
    fullCents,
    days: null,
    free: cents === 0,
  });
  /** The server's prices: standard $8.99 and express $19.99; the code makes standard free and express the difference. */
  function shopWithCode() {
    const shop = fakeShop();
    shop.quote = (asked) => {
      const plain = totals(asked);
      const off = asked.discountCode ? 899 : 0;
      const options = [option("Standard", 899 - off, 899), option("Express", 1999 - off, 1999)];
      const chosen = options.find((o) => o.id === (asked as { shippingOption?: string }).shippingOption) ?? options[0]!;
      return {
        ...plain,
        discount: off ? { code: CODE, label: "Free shipping", freeShipping: true } : null,
        shippingOptions: options,
        shippingOption: chosen,
        shippingCents: chosen.cents,
        totalCents: plain.subtotalCents + chosen.cents,
      };
    };
    return shop;
  }
  const rows = () =>
    [...document.querySelectorAll(".co-summary .co-row, .co-totals .co-row")].map((r) => [...r.children].map((c) => c.textContent));
  const apply = async () => {
    fireEvent.change(await screen.findByLabelText("Discount code"), { target: { value: CODE } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await screen.findByText(/· Free shipping$/);
  };

  it("shows shipping free with the code named, no money off, and no call to spend more for free shipping", async () => {
    shopWithCode();
    fillCart(REM);
    open();
    await payable();
    screen.getByText("Add $25.00 CAD more for free shipping.");
    await apply();
    expect(rows()).toContainEqual(["Code (SHIPFREE)", "Free shipping"]);
    expect(rows()).toContainEqual(["Shipping (Standard)", "Free"]);
    expect(rows()).toContainEqual(["Total", "$50.00 CAD"]);
    expect(rows().some(([label]) => label?.startsWith("Discount"))).toBe(false);
    expect(document.body.textContent).not.toContain("−$");
    expect(screen.queryByText(/more for free/)).toBeNull();
    screen.getByText("Your code gives you free standard shipping");
    // nor is the code said to cost the order its free shipping
    expect(screen.queryByText(/^With this code your items come to/)).toBeNull();
  });

  it("promises no free shipping while the shop offers none, but still says what the code gives", async () => {
    const shop = shopWithCode();
    shop.settings = { freeShippingThresholdCents: 0 };
    fillCart(REM);
    open();
    await payable();
    expect(document.querySelector(".co-meter")).toBeNull();
    expect(screen.queryByText(/free standard shipping|more for free|cheapest courier is free/)).toBeNull();
    await apply();
    screen.getByText("Your code gives you free standard shipping");
  });

  it("asks only the difference for a faster option, and everything is as before once the code is removed", async () => {
    shopWithCode();
    fillCart(REM);
    open();
    await payable();
    const before = rows();
    await apply();
    fireEvent.click(screen.getByRole("radio", { name: /^Express/ }));
    await waitFor(() => expect(rows()).toContainEqual(["Shipping (Express)", "$11.00 CAD"]));
    expect(rows()).toContainEqual(["Code (SHIPFREE)", "Free shipping"]);
    fireEvent.click(screen.getByRole("radio", { name: /^Standard/ }));
    fireEvent.click(within(document.querySelector<HTMLElement>(".co-code")!).getByRole("button", { name: "Remove code SHIPFREE" }));
    await waitFor(() => expect(rows()).toEqual(before));
    screen.getByText("Add $25.00 CAD more for free shipping.");
  });

  describe("answers the shopper's own press", () => {
    const said = () => document.querySelector("[data-announcer]")?.textContent ?? "";
    const codeBox = () => screen.getByLabelText<HTMLInputElement>("Discount code");
    const removeButton = () => screen.findByRole("button", { name: "Remove code SHIPFREE" });
    /** Types the code and presses Enter in its box, where the keyboard stays. */
    const enterCode = async () => {
      await payable();
      act(() => codeBox().focus());
      fireEvent.change(codeBox(), { target: { value: CODE } });
      fireEvent.submit(codeBox().form!);
    };
    beforeEach(() => announce(""));

    it("says that the code applies or was removed, and keeps the keyboard in its place", async () => {
      shopWithCode();
      open();
      await enterCode();
      const remove = await removeButton();
      expect(document.activeElement).toBe(remove);
      await pass(200);
      expect(said()).toBe("Code SHIPFREE applied: Free shipping.");

      fireEvent.click(remove);
      await waitFor(() => expect(document.activeElement).toBe(codeBox()));
      await pass(200);
      expect(said()).toBe("Code SHIPFREE removed.");
    });

    it("says it but leaves the keyboard alone when the shopper has moved on meanwhile", async () => {
      shopWithCode();
      open();
      await enterCode();
      const city = screen.getByRole("textbox", { name: "City" });
      act(() => city.focus());
      await removeButton();
      await pass(200);
      expect(document.activeElement).toBe(city);
      expect(said()).toBe("Code SHIPFREE applied: Free shipping.");
    });

    it("says and moves nothing for a code remembered from before", async () => {
      shopWithCode();
      rememberCode(CODE);
      open();
      await removeButton();
      await pass(500);
      expect(document.activeElement).toBe(document.body);
      expect(said()).toBe("");
    });

    it("leaves a refused code to its alert, with the keyboard in its box", async () => {
      const shop = fakeShop();
      shop.quote = (asked) => ({ ...totals(asked), discountMessage: asked.discountCode ? "That code has expired." : null });
      open();
      await enterCode();
      expect((await screen.findByRole("alert")).textContent).toBe("That code has expired.");
      await pass(500);
      expect(document.activeElement).toBe(codeBox());
      expect(said()).toBe("");
    });
  });

  it("promises free shipping only by the code when the shop offers none (an amount of 0)", async () => {
    const shop = shopWithCode();
    const priced = shop.quote;
    shop.quote = (asked) => ({ ...priced(asked), shippingLive: true });
    shop.settings = { freeShippingThresholdCents: 0 };
    open();
    await payable();
    expect(rows()).toContainEqual(["Shipping (Standard)", "$8.99 CAD"]);
    expect(document.body.textContent).not.toMatch(/unlocked|free standard shipping|more for free|cheapest courier is free/);
    await apply();
    expect(rows()).toContainEqual(["Shipping (Standard)", "Free"]);
    screen.getByText("Your code gives you free standard shipping");
    screen.getByText(/^The cheapest courier is free on this order/);
  });

  const FOR_PICKUP = "That code is for free shipping, and pickup is already free.";
  const EXPIRED = "That code has expired.";
  /** As above, with pickup offered: the code is refused there, and everywhere once `expired`. */
  function shopWithPickup() {
    const shop = Object.assign(shopWithCode(), { expired: false });
    shop.settings = { pickupInstructions: "Weekdays 4-7 pm" };
    const shipped = shop.quote;
    shop.quote = (asked) => {
      const pickup = (asked as { delivery?: string }).delivery === "pickup";
      const refused = asked.discountCode ? (pickup ? FOR_PICKUP : shop.expired ? EXPIRED : null) : null;
      const plain = refused || pickup ? { ...asked, discountCode: undefined } : asked;
      if (!pickup) return { ...shipped(plain), discountMessage: refused };
      const t = totals(plain);
      return { ...t, shippingCents: 0, totalCents: t.subtotalCents, discountMessage: refused };
    };
    return shop;
  }
  const choose = async (name: RegExp) => fireEvent.click(await screen.findByRole("radio", { name }));
  const pickUp = async () => {
    await choose(/Pick up in Calgary/);
    await screen.findAllByText(new RegExp(FOR_PICKUP));
    await waitFor(() => expect(rows()).toContainEqual(["Pickup in Calgary", "Free"]));
  };

  it("applies the code again, with nothing left said of pickup, when the shopper goes back to shipping", async () => {
    shopWithPickup();
    open();
    await payable();
    await apply();
    await pickUp();
    expect(rows().some(([label]) => label?.startsWith("Code"))).toBe(false);

    await choose(/Ship it to me/);
    await screen.findByText(/· Free shipping$/);
    await payable();
    expect(rows()).toContainEqual(["Code (SHIPFREE)", "Free shipping"]);
    expect(rows()).toContainEqual(["Shipping (Standard)", "Free"]);
    expect(document.body.textContent).not.toContain(FOR_PICKUP);
  });

  it("gives the new reason when the code no longer works once the shopper goes back to shipping", async () => {
    const shop = shopWithPickup();
    open();
    await payable();
    await apply();
    await pickUp();
    shop.expired = true;
    queryClient.removeQueries({ queryKey: ["cart", "quote"], type: "inactive" });
    await choose(/Ship it to me/);
    await screen.findByText(EXPIRED);
    await payable();
    expect(rows()).toContainEqual(["Shipping (Standard)", "$8.99 CAD"]);
    expect(document.body.textContent).not.toContain(FOR_PICKUP);
  });

  it("doesn't bring back a code the shopper cleared from the box while picking up", async () => {
    shopWithPickup();
    open();
    await payable();
    await apply();
    await pickUp();
    fireEvent.change(screen.getByLabelText("Discount code"), { target: { value: "" } });
    await choose(/Ship it to me/);
    await waitFor(() => expect(rows()).toContainEqual(["Shipping (Standard)", "$8.99 CAD"]));
    await payable();
    await pass(1000);
    expect(rows().some(([label]) => label?.startsWith("Code"))).toBe(false);
    expect(document.body.textContent).not.toContain(FOR_PICKUP);
  });
});

describe("Checkout, on a computer more than one person uses", () => {
  const [ANA, BEN] = ["ana@example.com", "ben@example.com"];
  const OWNER = "spinhobby-checkout-owner";
  const ADDRESS = "spinhobby-checkout-address";
  const BENS = {
    firstName: "Ben",
    lastName: "Roy",
    address1: "5 King St",
    address2: null,
    city: "Calgary",
    province: "AB",
    postalCode: "T2P 1J9",
    country: "CA",
    phone: null,
  };
  /** Ben's account holds his own saved address. */
  function shopOfBen() {
    const shop = fakeShop();
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      new URL(url).pathname === "/account/address" && !init?.method
        ? Promise.resolve(json(200, { address: getSession()?.user.email === BEN ? BENS : null }))
        : answer(url, init),
    );
    return shop;
  }
  /** What checkout kept of Ana's: her email and street, and whose they are (null: kept before that was noted). */
  const keptOfAna = (owner: string | null) => {
    localStorage.setItem("spinhobby-checkout-email", JSON.stringify(ANA));
    const hers = { ...(JSON.parse(localStorage.getItem(ADDRESS)!) as object), firstName: "Ana", address1: "9 Elm Ave" };
    localStorage.setItem(ADDRESS, JSON.stringify(hers));
    if (owner !== null) localStorage.setItem(OWNER, owner);
  };
  const values = () => [...document.querySelectorAll<HTMLInputElement>(".co-main input.sh-input")].map((i) => i.value);
  const saves = (shop: ReturnType<typeof fakeShop>) => shop.sent.filter((s) => s.path === "/account/address" && s.method === "PUT");
  const pay = async () => {
    await payable();
    fireEvent.click(payButton());
    await confirmed();
  };
  afterEach(() => signedInAs(""));

  it("shows and saves only the details of the account signed in now", async () => {
    const shop = shopOfBen();
    keptOfAna(ANA);
    signedInAs(BEN);
    open();
    expect(values()).not.toContain("9 Elm Ave");
    await waitFor(() => expect(values()).toContain("5 King St"));
    expect(values()).toContain(BEN);
    expect(values()).not.toContain("Ana");
    await pay();
    expect(saves(shop)).toHaveLength(1);
    expect(saves(shop)[0]!.body).toMatchObject({ firstName: "Ben", address: { address1: "5 King St" } });
  });

  it("starts again when another account signs in while the page is open", async () => {
    shopOfBen();
    keptOfAna(ANA);
    signedInAs(ANA);
    open();
    await payable();
    signedInAs(""); // the session ended by itself: the form stays
    expect(values()).toContain("9 Elm Ave");
    signedInAs(BEN);
    await waitFor(() => expect(values()).toContain("5 King St"));
    expect(values()).toContain(BEN);
    expect(values()).not.toContain("9 Elm Ave");
    expect(localStorage.getItem(OWNER)).toBe(BEN);
  });

  it("keeps what a guest typed when they sign in", async () => {
    const shop = shopOfBen();
    open();
    await payable();
    fireEvent.change(screen.getByRole("textbox", { name: "Address" }), { target: { value: "77 Oak Rd" } });
    signedInAs(BEN);
    await pay();
    expect(saves(shop)[0]!.body).toMatchObject({ address: { address1: "77 Oak Rd" } });
  });

  it("doesn't save an address kept by an earlier version under another email to the account", async () => {
    const shop = shopOfBen();
    keptOfAna(null);
    signedInAs(BEN);
    open();
    expect(values()).toContain("9 Elm Ave");
    await pay();
    expect(saves(shop)).toEqual([]);
  });

  it("keeps nothing in the browser once the shopper signs out", async () => {
    shopOfBen();
    keptOfAna(ANA);
    signedInAs(ANA);
    await act(() => signOut());
    for (const key of ["spinhobby-checkout-email", ADDRESS, OWNER]) expect(localStorage.getItem(key)).toBeNull();
  });
});

describe("Checkout's delivery options", () => {
  type Courier = { service: string; fullCents: number };
  const A: Courier = { service: "Expedited Parcel", fullCents: 1240 };
  const B: Courier = { service: "Regular Parcel", fullCents: 1000 };
  const idOf = (c: Courier) => `canada-post:${c.service.toLowerCase().replace(/ /g, "-")}`;
  const SMALL_TOWN = "T0J 0A0";
  const sentOption = (asked: unknown) => (asked as { shippingOption?: string }).shippingOption;

  /** Prices as the API does: cheapest first, free over $75, and the option asked for while it is offered. */
  function shopWithCouriers(offered: (asked: Asked & { postalCode?: string }) => Courier[]) {
    const shop = fakeShop();
    shop.quote = (asked) => {
      const plain = totals(asked);
      const rates = [...offered(asked)].sort((a, b) => a.fullCents - b.fullCents);
      const off = plain.subtotalCents >= 7500 ? rates[0]!.fullCents : 0;
      const options = rates.map((c) => ({
        id: idOf(c),
        carrier: "Canada Post",
        service: c.service,
        cents: c.fullCents - off,
        fullCents: c.fullCents,
        days: 3,
        free: c.fullCents === off,
      }));
      const chosen = options.find((o) => o.id === sentOption(asked)) ?? options[0]!;
      const shipping = { shippingOptions: options, shippingOption: chosen, shippingLive: true, shippingCents: chosen.cents };
      return { ...plain, ...shipping, totalCents: plain.subtotalCents + chosen.cents };
    };
    return shop;
  }
  /** A alone costs less at the address saved, B in the small town. */
  const cheaperInTown = (asked: { postalCode?: string }) => (asked.postalCode === SMALL_TOWN ? [A, B] : [A, { ...B, fullCents: 1500 }]);
  const radio = (c: Courier) => screen.getByRole<HTMLInputElement>("radio", { name: new RegExp(c.service) });
  const typePostal = (value: string) => fireEvent.change(screen.getByRole("textbox", { name: "Postal code" }), { target: { value } });
  const intent = (shop: ReturnType<typeof fakeShop>) =>
    shop.sent.find((s) => s.path === "/checkout/intent")?.body as { quote: object } | undefined;

  it("are the cheapest of each quote while the shopper has chosen none", async () => {
    const shop = shopWithCouriers(cheaperInTown);
    fillCart(REM, MIKU); // $80, over the free-shipping line
    open();
    await payable();
    expect(radio(A).checked).toBe(true);
    typePostal(SMALL_TOWN);
    await total("80.00");
    await payable();
    expect(radio(B).checked).toBe(true);
    expect(shop.quotes.at(-1)).toMatchObject({ postalCode: SMALL_TOWN });
    expect(shop.quotes.map(sentOption).filter(Boolean)).toEqual([]);

    fireEvent.click(payButton());
    await confirmed();
    expect(sentOption(intent(shop)!.quote)).toBe(idOf(B)); // the one on screen
  });

  it("keep the one the shopper chose while it is offered", async () => {
    const shop = shopWithCouriers(cheaperInTown);
    open();
    await payable();
    fireEvent.click(radio(B));
    await total("65.00");
    fireEvent.click(radio(A));
    await total("62.40");
    typePostal(SMALL_TOWN);
    await waitFor(() => expect(shop.quotes.at(-1)).toMatchObject({ postalCode: SMALL_TOWN }));
    await payable();
    expect(radio(A).checked).toBe(true);
    await total("62.40");
  });

  describe("once the one the shopper chose goes", () => {
    const FAST: Courier = { service: "Xpresspost", fullCents: 2500 };
    const GONE =
      "Canada Post · Xpresspost isn't offered for this order any more. Canada Post · Expedited Parcel is selected: check it before you pay.";
    /** Xpresspost is offered everywhere but in the small town. */
    const notInTown = (asked: { postalCode?: string }) => (asked.postalCode === SMALL_TOWN ? [A, B2] : [A, B2, FAST]);
    const B2: Courier = { ...B, fullCents: 1500 };
    const loseFast = async () => {
      open();
      await payable();
      fireEvent.click(radio(FAST));
      await total("75.00");
      typePostal(SMALL_TOWN);
      await total("62.40");
      await payable();
    };

    it("say which one is selected instead, by the Pay button too, until the shopper chooses", async () => {
      shopWithCouriers(notInTown);
      await loseFast();
      expect(screen.getByRole("alert").textContent).toBe(GONE); // the one that is announced
      expect(screen.getAllByText(GONE)).toHaveLength(2);
      expect(radio(A).checked).toBe(true);
      fireEvent.click(radio(A));
      expect(screen.queryByText(GONE)).toBeNull();
      await payable();
    });

    it("say so still, and which is selected, when it is offered again", async () => {
      shopWithCouriers(notInTown);
      await loseFast();
      typePostal("T2G 0K6");
      const again = "Canada Post · Xpresspost is offered again, but Canada Post · Expedited Parcel is selected: check it before you pay.";
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(again));
    });

    it("say nothing of it to a shopper who chose none", async () => {
      shopWithCouriers(notInTown);
      open();
      await payable();
      typePostal(SMALL_TOWN);
      await waitFor(() => expect(screen.queryByRole("radio", { name: /Xpresspost/ })).toBeNull());
      await payable();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("say it once when it goes at the press on Pay", async () => {
      let offered = [A, FAST];
      shopWithCouriers(() => offered);
      open();
      await payable();
      fireEvent.click(radio(FAST));
      await total("75.00");
      await payable();
      offered = [A];
      fireEvent.click(payButton());
      await screen.findByText(/The delivery option shown isn't offered any more/);
      await payable();
      screen.getByRole("alert"); // throws if there were two
      expect(radio(A).checked).toBe(true);
    });
  });

  it("stop the payment, with the reason, when the one shown went since the totals were", async () => {
    let offered = [A, { ...B, fullCents: 1500 }];
    const shop = shopWithCouriers(() => offered);
    open();
    await payable();
    offered = [{ ...B, fullCents: 1500 }];
    fireEvent.click(payButton());
    const alert = await screen.findByText(/The delivery option shown isn't offered any more, so the next one is selected\./);
    expect(alert.textContent).toContain("Your new total is $65.00 CAD");
    await payable();
    expect(radio(B).checked).toBe(true);
    expect(intent(shop)).toBeUndefined();
  });
});

describe("Checkout, with a discount code for one use per customer", () => {
  const USED = "You've already used this code.";
  const CODE = "FIRST1";
  /** A shop where hana@example.com has already used the code: her quotes are priced without it, and say so. */
  function shopWithCode() {
    const shop = fakeShop();
    shop.quote = (asked) => {
      const plain = totals(asked);
      if (!asked.discountCode) return plain;
      if (asked.email === "hana@example.com") return { ...plain, discountMessage: USED };
      return { ...plain, discount: { code: CODE, label: "$10 off" }, discountCents: 1000, totalCents: plain.totalCents - 1000 };
    };
    return shop;
  }
  const apply = () => {
    fireEvent.change(screen.getByLabelText("Discount code"), { target: { value: CODE } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  };

  it("tells a guest who has used it before Pay is pressed", async () => {
    const shop = shopWithCode();
    localStorage.setItem("spinhobby-checkout-email", JSON.stringify(""));
    open();
    await total("58.99");
    apply();
    await total("48.99");
    expect(shop.quotes.at(-1)).not.toHaveProperty("email");

    typeEmail(" Hana@Example.com");
    await screen.findByText(USED);
    await total("58.99");
    // said by the Pay button with the new total, and marked on the folded summary; paying stays possible
    await screen.findByText(`The code ${CODE} has been taken off. ${USED} Your total is now $58.99 CAD.`);
    within(screen.getByRole("button", { name: /order summary/ })).getByRole("img", { name: "Needs your attention" });
    await payable();
    expect(shop.quotes.find((asked) => asked.email)).toMatchObject({ email: "hana@example.com", discountCode: CODE });
    await waitFor(() => expect(shop.quotes.at(-1)).not.toHaveProperty("email"));
    expect(shop.payments).toBe(0);
  });

  it("takes the code again as soon as the email is corrected", async () => {
    shopWithCode();
    rememberCode(CODE);
    open();
    await screen.findByText(USED);
    typeEmail("hanako@example.com");
    apply();
    await total("48.99");
    expect(screen.queryByText(new RegExp(USED))).toBeNull();
    await payable();
  });

  it("answers a code refused as it is typed beside its box only", async () => {
    shopWithCode();
    open();
    await payable();
    apply();
    await screen.findByText(USED);
    await payable();
    expect(screen.queryByText(/has been taken off/)).toBeNull();
    expect(screen.queryByRole("img", { name: "Needs your attention" })).toBeNull();
  });

  it("asks once for an email typed at a stretch, and not at all for an unfinished one", async () => {
    const shop = shopWithCode();
    localStorage.setItem("spinhobby-checkout-email", JSON.stringify(""));
    rememberCode(CODE);
    open();
    await total("48.99");
    await pass(1000);
    const asked = shop.quotes.length;
    typeEmail("aki@example");
    await pass(1000);
    expect(shop.quotes).toHaveLength(asked);
    for (const value of ["aki@example.c", "aki@example.co", "aki@example.com"]) typeEmail(value);
    await pass(1000);
    expect(shop.quotes.slice(asked).map((q) => q.email)).toEqual(["aki@example.com"]);
  });

  it("prices nothing again, with Pay left on, when an email is typed with no code applied", async () => {
    const shop = shopWithCode();
    open();
    await payable();
    const asked = shop.quotes.length;
    typeEmail("aki@example.com");
    expect(payButton().disabled).toBe(false);
    await pass(1000);
    expect(shop.quotes).toHaveLength(asked);
    expect(shop.quotes.some((q) => "email" in q)).toBe(false);
  });

  it("asks about an earlier payment without the email", async () => {
    const shop = shopWithCode();
    rememberCode(CODE);
    keepHold(TOKEN, ORDER);
    markWaiting({ order: ORDER, variationIds: [MIKU.variationId], code: CODE });
    open();
    await waitFor(() => expect(shop.quotes.some((asked) => asks(asked, MIKU))).toBe(true));
    for (const asked of shop.quotes.filter((q) => asks(q, MIKU))) expect(asked).not.toHaveProperty("email");
  });
});

describe("Checkout, telling only what it knows about the money and the order", () => {
  it("names an item that left the catalog, and takes only that one out when the cart is updated", async () => {
    const shop = fakeShop();
    const gone = { variationId: MIKU.variationId, code: "OUT_OF_STOCK", message: "An item in your cart is no longer available." };
    shop.quote = (asked) => ({
      ...totals({ items: asked.items.filter((i) => i.variationId !== MIKU.variationId) }),
      warnings: asks(asked, MIKU) ? [gone] : [],
    });
    fillCart(REM, MIKU);
    open();
    expect((await screen.findByRole("alert")).textContent).toContain("Miku figure is no longer available.");
    expect(screen.queryByText(gone.message)).toBeNull();
    expect(payButton().disabled).toBe(true);
    fireEvent.click(screen.getAllByRole("button", { name: "Update my cart" })[0]!);
    await cartHolds(REM);
    await payable();
  });

  it("shows no $0.00 and no shipping-only total when the one item left was refused", async () => {
    const shop = fakeShop();
    shop.quote = () => ({
      ...totals({ items: [] }),
      warnings: [{ variationId: REM.variationId, code: "OUT_OF_STOCK", message: "Rem figure is in another checkout." }],
    });
    open();
    // said by the Pay button and in the order summary
    expect(await screen.findAllByText("Rem figure is in another checkout.")).toHaveLength(2);
    expect(payButton().textContent).toContain("Place order: —");
    expect(payButton().disabled).toBe(true);
    expect(screen.getByRole("button", { name: /order summary/ }).textContent).toContain("—");
    const row = (label: string) => screen.getByText(label, { selector: ".co-row > span" }).nextSibling?.textContent;
    expect(row("Subtotal")).toBe("$50.00 CAD");
    for (const label of ["Shipping", "Tax", "Total"]) expect(row(label)).toBe("—");
    screen.getByText("Add $25.00 CAD more for free shipping.");
    expect(document.querySelector(".co-meter")?.textContent).toContain("Add $25.00 CAD more");
    expect(document.body.textContent).not.toMatch(/\$(0\.00|8\.99|75\.00)/);
  });

  it("speaks of pre-orders only to a cart that holds one", async () => {
    fakeShop();
    const page = open();
    await payable();
    screen.getByText("Charged in CAD.");
    page.unmount();
    const [line] = JSON.parse(localStorage.getItem(CART)!) as CartLine[];
    localStorage.setItem(CART, JSON.stringify([{ ...line, isPreorder: true }]));
    open();
    screen.getByText("Charged in CAD. Pre-order items are charged now and ship on release.");
  });

  /** An order sent with hana@example.com, whose payment went through after the form came to say something else. */
  async function confirmedAfterEdit(keep: () => void) {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...settled(true) });
    keep();
    localStorage.setItem("spinhobby-checkout-email", JSON.stringify("typed-since@example.com"));
    const page = open();
    await confirmed();
    return page;
  }
  const kept = { order: ORDER, variationIds: [REM.variationId], code: null };

  it("names the email sent with the order on a late confirmation, also after a reload of it, until someone else signs in", async () => {
    const page = await confirmedAfterEdit(() => {
      keepHold(TOKEN, ORDER, { ...kept, email: "hana@example.com" });
      markWaiting({ ...kept, email: "hana@example.com" });
    });
    screen.getByText("hana@example.com");
    expect(waitingList()).toEqual([]);
    page.unmount();
    const reloaded = open(`/checkout/success?order=${ORDER}`);
    await screen.findByText("hana@example.com");
    expect(screen.queryByText("typed-since@example.com")).toBeNull();
    reloaded.unmount();
    holdAccount("someone@example.com");
    expect(placedEmail(ORDER)).toBeNull();
  });

  it("falls back to the form's email for a payment kept without one", async () => {
    await confirmedAfterEdit(() => waitOn(ORDER, REM));
    screen.getByText("typed-since@example.com");
  });
});

describe("Checkout, when the shopper changes the lines in the summary", () => {
  const said = () => document.querySelector("[data-announcer]")?.textContent ?? "";
  const lineOf = (item: { name: string }) => within(screen.getByLabelText(`Quantity for ${item.name}`));
  const press = (item: { name: string }, button: string) => {
    const el = lineOf(item).getByRole("button", { name: button });
    act(() => el.focus());
    fireEvent.click(el);
  };
  beforeEach(() => announce(""));

  it("keeps the keyboard in the list, and says what was removed with the new total", async () => {
    fakeShop();
    fillCart(REM, MIKU);
    open();
    await payable();
    press(REM, "Remove");
    await waitFor(() => expect(document.activeElement).toBe(lineOf(MIKU).getByRole("button", { name: "Decrease" })));
    await payable();
    await pass(200);
    expect(said()).toBe("Rem figure removed. Total $38.99 CAD.");

    press(MIKU, "Decrease"); // the last one
    const heading = await screen.findByRole("heading", { name: "Your cart is empty" });
    expect(document.activeElement).toBe(heading);
    await pass(200);
    expect(said()).toBe("Miku figure removed.");
  });

  it("says a quantity once after quick presses", async () => {
    fakeShop();
    open();
    await payable();
    press(REM, "Increase");
    press(REM, "Increase");
    await pass(200);
    expect(said()).toBe(""); // its total is still being worked out
    await payable();
    await pass(200);
    expect(said()).toBe("Quantity of Rem figure: 3. Total $158.99 CAD.");
    expect(document.activeElement).toBe(lineOf(REM).getByRole("button", { name: "Increase" }));
  });

  it("says and moves nothing when another tab takes a line out", async () => {
    fakeShop();
    fillCart(REM, MIKU);
    open();
    await payable();
    fillCart(MIKU);
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: CART })));
    await waitFor(() => expect(screen.queryByText(REM.name)).toBeNull());
    await payable();
    await pass(500);
    expect(said()).toBe("");
    expect(document.activeElement).toBe(document.body);
  });
});

describe("Checkout, saving the cart for a reminder email", () => {
  const [WRONG, RIGHT] = ["ana@example.co", "ana@example.com"];
  const shopWithReminders = () => {
    const shop = fakeShop();
    const answer = globalThis.fetch;
    const reminders = { refuse: false };
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const answered = await answer(url, init);
      return new URL(url).pathname === "/checkout/cart-reminder" ? json(reminders.refuse ? 500 : 200, { error: "Busy" }) : answered;
    });
    return Object.assign(reminders, {
      /** What was asked of the reminders, in order: whose, and for how many lines (0 removes it). */
      asked: () =>
        shop.sent
          .filter((s) => s.path === "/checkout/cart-reminder")
          .map((s) => s.body as { email: string; lines: unknown[] })
          .map((b) => [b.email, b.lines.length]),
    });
  };
  const emailBox = () => screen.getByPlaceholderText<HTMLInputElement>("you@example.com");
  const tick = () => fireEvent.click(screen.getByRole("checkbox", { name: /Email me my cart/ }));
  const enter = (value: string) => {
    act(() => emailBox().focus());
    typeEmail(value);
  };
  const leaveBox = async () => {
    act(() => emailBox().blur());
    await pass(2000);
  };

  it("removes the one of a mistyped address, and only then saves it for the corrected one", async () => {
    const reminders = shopWithReminders();
    open();
    await payable();
    enter(WRONG);
    tick(); // (a press by the test leaves the keyboard in the email box)
    await pass(3000);
    expect(reminders.asked()).toEqual([]); // still in the box: an address being typed is nobody's yet
    await leaveBox();
    expect(reminders.asked()).toEqual([[WRONG, 1]]);
    enter(RIGHT);
    await pass(3000);
    expect(reminders.asked()).toHaveLength(1);
    await leaveBox();
    expect(reminders.asked().slice(1)).toEqual([
      [WRONG, 0],
      [RIGHT, 1],
    ]);
    await pass(3000);
    expect(reminders.asked()).toHaveLength(3);
  });

  it("removes it after a reload too, and when the box is unticked with the correction", async () => {
    const reminders = shopWithReminders();
    open();
    await payable();
    tick();
    typeEmail(WRONG);
    await pass(2000);
    expect(reminders.asked()).toEqual([[WRONG, 1]]);
    cleanup();
    open();
    await payable();
    tick();
    typeEmail(RIGHT);
    await pass(2000);
    expect(reminders.asked().slice(1)).toEqual([[WRONG, 0]]);
  });

  it("saves no second one while the first couldn't be removed, and tries again at the next change", async () => {
    const reminders = shopWithReminders();
    open();
    await payable();
    tick();
    typeEmail(WRONG);
    await pass(2000);
    reminders.refuse = true;
    typeEmail(RIGHT);
    await pass(2000);
    expect(reminders.asked().slice(1)).toEqual([[WRONG, 0]]);
    reminders.refuse = false;
    fireEvent.click(screen.getByRole("button", { name: "Increase" }));
    await pass(2000);
    expect(reminders.asked().slice(2)).toEqual([
      [WRONG, 0],
      [RIGHT, 1],
    ]);
  });

  it("removes it once the box is unticked, and asks nothing for a shopper who never ticked it", async () => {
    const reminders = shopWithReminders();
    open();
    await payable();
    typeEmail(WRONG);
    await pass(2000);
    typeEmail(RIGHT);
    await pass(2000);
    expect(reminders.asked()).toEqual([]);
    tick();
    await pass(2000);
    tick();
    await pass(2000);
    expect(reminders.asked()).toEqual([
      [RIGHT, 1],
      [RIGHT, 0],
    ]);
  });
});

describe("Checkout, telling the bank's card check who pays", () => {
  const HANA = { givenName: "Hana", familyName: "Sato", email: "hana@example.com" };

  it("gives the billing address: the shipping one, or the shopper's own when they enter another", async () => {
    const shop = fakeShop("square");
    open();
    await payable();
    const shipped = { countryCode: "CA", state: "AB", city: "Calgary", postalCode: "T2G 0K6", addressLines: ["100 8 Ave SE"] };
    expect(cardBilling).toEqual({ ...HANA, ...shipped });

    fireEvent.click(screen.getByRole("checkbox", { name: "Same as the shipping address" }));
    const typed = { firstName: " Mei ", lastName: "Chan", address1: "10 Jasper Ave", city: "Edmonton", postalCode: "T5J 0N3" };
    for (const [name, value] of Object.entries(typed))
      fireEvent.change(document.getElementById(`co-billing-${name}`)!, { target: { value } });
    expect(cardBilling).toEqual({
      givenName: "Mei",
      familyName: "Chan",
      email: HANA.email,
      countryCode: "CA",
      state: "AB",
      city: "Edmonton",
      postalCode: "T5J 0N3",
      addressLines: ["10 Jasper Ave"],
    });
    await payable();
    fireEvent.click(payButton());
    await confirmed();
    const sent = shop.sent.find((s) => s.path === "/checkout/intent")!.body;
    expect(sent).toMatchObject({ shipping: { firstName: "Hana" }, billing: { firstName: "Mei", postalCode: "T5J 0N3" } });
  });

  it("gives no address for an order that is picked up", async () => {
    const shop = fakeShop("square");
    shop.settings = { pickupInstructions: "Weekdays 4-7 pm" };
    open();
    fireEvent.click(await screen.findByRole("radio", { name: /Pick up in Calgary/ }));
    await payable();
    expect(cardBilling).toEqual(HANA);
    fireEvent.change(screen.getByRole("textbox", { name: "Phone number after +1" }), { target: { value: "4165550123" } });
    expect(cardBilling).toEqual({ ...HANA, phone: "+1 416-555-0123" });
  });
});

describe("Checkout's confirmation", () => {
  const CHECKOUT_TITLE = "Checkout | Spin Hobby";
  const CONFIRMED_TITLE = "Order confirmed | Spin Hobby";
  /** The server's answer for the order just placed. */
  const placedAs = (status: string) => (): Response => {
    const isPreorder = status === "preorder_reserved";
    const order: ConfirmedOrder = {
      id: ORDER,
      status,
      stage: isPreorder ? "preorder" : "to_ship",
      subtotalCents: 5000,
      discountCode: null,
      discountCents: 0,
      shippingCents: 899,
      taxCents: 0,
      totalCents: 5899,
      refundedCents: 0,
      items: [{ name: REM.name, imageUrl: null, quantity: 1, unitPriceCents: 5000, isPreorder }],
      shipTo: {
        firstName: "Hana",
        lastName: "Sato",
        address1: "100 8 Ave SE",
        address2: null,
        city: "Calgary",
        province: "AB",
        postalCode: "T2G 0K6",
        country: "CA",
      },
      delivery: { method: "standard", carrier: null, service: null, days: null },
      pickup: null,
    };
    return json(200, { order });
  };
  /** Pays for the cart; the shop records the order with this status. */
  async function pay(shop: ReturnType<typeof fakeShop>, status: string) {
    shop.payment = () => json(200, { orderId: ORDER, status });
    const page = open();
    await payable();
    expect(document.title).toBe(CHECKOUT_TITLE);
    fireEvent.click(payButton());
    await confirmed();
    return page;
  }
  /** Loads the page again at the address it now has, with nothing left of what it had been told. */
  async function reload(page: ReturnType<typeof open>) {
    page.unmount();
    queryClient.clear();
    open(`/checkout/success?order=${ORDER}`);
    await confirmed();
  }

  it("calls a pre-order reserved after paying and after a reload, never packed", async () => {
    const shop = fakeShop();
    shop.confirmation = placedAs("preorder_reserved");
    const saysReserved = async () => {
      const said = (await screen.findByText("Pre-order reserved.")).closest("p")!;
      expect(said.textContent).toContain("It ships when it's released");
      expect(said.textContent).toContain("hana@example.com");
      expect(document.body.textContent).not.toMatch(/packing it/);
    };
    const page = await pay(shop, "preorder_reserved");
    await saysReserved();
    await reload(page);
    await saysReserved();
    expect(shop.lookups).toBe(2); // once for each time the page was loaded
    expect(window.location.pathname + window.location.search).toBe(`/checkout/success?order=${ORDER}`);
  });

  it("says an order of items in stock is paid and being packed", async () => {
    const shop = fakeShop();
    shop.confirmation = placedAs("paid");
    await pay(shop, "paid");
    expect((await screen.findByText("Paid.")).closest("p")!.textContent).toContain("We're packing it.");
  });

  it("keeps the thank-you when the shop can't say how the order stands, and doesn't ask again when the buyer comes back", async () => {
    const shop = fakeShop();
    const comeBack = async () => {
      act(() => void window.dispatchEvent(new Event("visibilitychange")));
      await pass(1000);
    };
    const page = await pay(shop, "preorder_reserved");
    screen.getByText(/Your pre-order is reserved/);
    await waitFor(() => expect(shop.lookups).toBe(1));
    await pass(1000);
    await comeBack();
    expect(shop.lookups).toBe(1);

    await reload(page);
    await waitFor(() => expect(shop.lookups).toBe(2));
    await pass(1000);
    await comeBack();
    expect(shop.lookups).toBe(2);
    screen.getByText(/Your order is in/);
    expect(document.body.textContent).not.toMatch(/packing it/);
  });

  it("has its own page title after paying and after a reload", async () => {
    const page = await pay(fakeShop(), "paid");
    expect(document.title).toBe(CONFIRMED_TITLE);
    await reload(page);
    expect(document.title).toBe(CONFIRMED_TITLE);
  });

  it("puts the keyboard on the thank-you after paying, and leaves it alone on a reload", async () => {
    const page = await pay(fakeShop(), "paid");
    expect(document.activeElement).toBe(await confirmed());
    await reload(page);
    await pass(1000);
    expect(document.activeElement).toBe(document.body);
  });

  it("gives the title back to checkout when the buyer returns to the items left", async () => {
    const shop = fakeShop();
    shop.quote = (asked) => ({ ...totals(asked), ...(asks(asked, REM) ? settled(true) : SILENT) });
    fillCart(REM, MIKU);
    waitOn(ORDER, REM);
    open();
    await confirmed();
    expect(document.title).toBe(CONFIRMED_TITLE);
    fireEvent.click(screen.getByRole("link", { name: "Back to checkout" }));
    await payable();
    expect(document.title).toBe(CHECKOUT_TITLE);
  });
});

describe("Checkout, when Pay is pressed with details missing", () => {
  const scrolled = vi.fn();
  beforeEach(() => {
    scrolled.mockReset();
    Element.prototype.scrollIntoView = scrolled; // jsdom has none
  });

  const ADDRESS = "spinhobby-checkout-address";
  const savedAddress = (changes: object) =>
    localStorage.setItem(ADDRESS, JSON.stringify({ ...(JSON.parse(localStorage.getItem(ADDRESS)!) as object), ...changes }));
  const box = (name: string) => screen.getByRole("textbox", { name });
  const byId = (id: string) => document.getElementById(id)!;
  /** What a screen reader adds after the box's name: the text of everything it is described by. */
  const description = (el: HTMLElement) =>
    (el.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .filter(Boolean)
      .map((id) => byId(id).textContent);
  const pressPay = async () => {
    await payable();
    fireEvent.click(payButton());
  };
  const focused = (el: () => HTMLElement) => waitFor(() => expect(document.activeElement).toBe(el()));
  const listedProblems = () => within(screen.getByRole("alert")).getAllByRole("link");
  /** Presses PayPal's buttons while they are off: no window opens and the shopper is not taken to any box. */
  const pressFadedPayPal = async () => {
    expect(payButton().disabled).toBe(true);
    const opened = paypalOpened;
    fireEvent.click(screen.getByRole("button", { name: "Faded PayPal" }));
    await pass(100);
    expect(paypalOpened).toBe(opened);
    expect(scrolled).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(box("Last name"));
  };

  it.each<Provider>(["test", "square", "paypal"])(
    "goes to the empty box, with one alert, and pays once it is filled in (%s)",
    async (provider) => {
      const shop = fakeShop(provider);
      savedAddress({ lastName: "" });
      open();
      await pressPay();
      await focused(() => box("Last name"));
      expect(scrolled).toHaveBeenCalledTimes(1);
      expect(scrolled).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
      expect(box("Last name").getAttribute("aria-invalid")).toBe("true");
      expect(description(box("Last name"))).toEqual(["Required"]);
      expect(box("First name").getAttribute("aria-invalid")).toBeNull();
      expect(listedProblems().map((a) => a.textContent)).toEqual(["Last name"]); // getByRole: the page has this one alert
      expect(shop.payments).toBe(0);
      expect(paypalOpened).toBe(0);

      fireEvent.change(box("Last name"), { target: { value: "Sato" } });
      expect(screen.queryByRole("alert")).toBeNull();
      expect(box("Last name").getAttribute("aria-invalid")).toBeNull();
      await pressPay();
      await confirmed();
      expect(paypalOpened).toBe(provider === "paypal" ? 1 : 0);
    },
  );

  it("keeps PayPal off while the cart can't be priced, also with details missing", async () => {
    const shop = fakeShop("paypal");
    shop.quote = () => {
      throw new TypeError("Failed to fetch");
    };
    savedAddress({ lastName: "" });
    open();
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(payButton().disabled).toBe(true);
    await pressFadedPayPal();
    expect(box("Last name").getAttribute("aria-invalid")).toBeNull();
    shop.quote = totals;
    fireEvent.click(again);
    await payable();
  });

  it("keeps PayPal off while an earlier payment is being checked, also with details missing", async () => {
    const shop = fakeShop("paypal");
    shop.quote = (asked) => ({ ...totals(asked), ...STILL });
    waitOn(ORDER, REM);
    savedAddress({ lastName: "" });
    open();
    await screen.findByText(new RegExp(CHECKING));
    await waitFor(() => expect(screen.queryByText("Updating totals…")).toBeNull());
    expect(payButton().disabled).toBe(true);
    await pressFadedPayPal();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box("Last name").getAttribute("aria-invalid")).toBeNull();
  });

  it("leaves the shopper where they are when PayPal is pressed again while the approved payment is being taken", async () => {
    const shop = fakeShop("paypal");
    let respond!: (r: Response) => void;
    shop.payment = () => new Promise<Response>((resolve) => (respond = resolve));
    open();
    await pressPay();
    await screen.findByText("Processing your payment…");
    fireEvent.change(box("Last name"), { target: { value: "" } });
    await pressFadedPayPal();
    expect(shop.payments).toBe(1);
    respond(json(200, { orderId: ORDER, status: "paid" }));
    await confirmed();
  });

  it("brings the box into view without gliding for people who ask for less motion", async () => {
    fakeShop();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    savedAddress({ city: "" });
    open();
    await pressPay();
    await focused(() => box("City"));
    expect(scrolled).toHaveBeenCalledWith({ block: "center", behavior: "auto" });
  });

  it("lists every problem in page order, billing included, each a link to its box", async () => {
    fakeShop();
    localStorage.setItem("spinhobby-checkout-email", JSON.stringify(""));
    savedAddress({ city: "", postalCode: "" });
    open();
    fireEvent.click(screen.getByRole("checkbox", { name: "Same as the shipping address" }));
    await pressPay();
    await focused(() => box("Email"));
    expect(listedProblems().map((a) => a.textContent)).toEqual([
      "Email",
      "City",
      "Postal code",
      "First name (billing address)",
      "Last name (billing address)",
      "Address (billing address)",
      "City (billing address)",
      "Postal code (billing address)",
    ]);
    for (const link of listedProblems()) {
      fireEvent.click(link);
      const target = byId(link.getAttribute("href")!.slice(1));
      expect(document.activeElement).toBe(target);
      expect(target.getAttribute("aria-invalid")).toBe("true");
      expect(description(target)).toHaveLength(1);
    }
  });

  it("speaks of one press only: a problem that comes after it waits for the next press", async () => {
    fakeShop();
    savedAddress({ lastName: "", city: "" });
    open();
    await pressPay();
    await focused(() => box("Last name"));
    fireEvent.change(box("City"), { target: { value: "Calgary" } });
    expect(listedProblems().map((a) => a.textContent)).toEqual(["Last name"]);
    // emptied again: marked on the box, without the alert speaking up meanwhile
    fireEvent.change(box("City"), { target: { value: "" } });
    expect(listedProblems().map((a) => a.textContent)).toEqual(["Last name"]);
    expect(box("City").getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(box("City"), { target: { value: "Calgary" } });
    fireEvent.change(box("Last name"), { target: { value: "Sato" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Same as the shipping address" }));
    expect(screen.queryByRole("alert")).toBeNull();
    await screen.findByText("Fill in your billing address to pay.");
    // the boxes that just opened are not wrong yet: each says so once it has been left empty
    expect(byId("co-billing-firstName").getAttribute("aria-invalid")).toBeNull();
    expect(byId("co-billing-city").getAttribute("aria-invalid")).toBeNull();
    fireEvent.blur(byId("co-billing-firstName"));
    expect(byId("co-billing-firstName").getAttribute("aria-invalid")).toBe("true");
    expect(byId("co-billing-city").getAttribute("aria-invalid")).toBeNull();

    await pressPay();
    await focused(() => byId("co-billing-firstName"));
    expect(listedProblems()).toHaveLength(5);
    expect(byId("co-billing-city").getAttribute("aria-invalid")).toBe("true");
  });

  it("goes to the billing address when only that one is incomplete", async () => {
    fakeShop();
    open();
    fireEvent.click(screen.getByRole("checkbox", { name: "Same as the shipping address" }));
    await pressPay();
    await focused(() => byId("co-billing-firstName"));
    screen.getByText("Fill in your billing address to pay."); // the billing boxes are below it
  });

  it("says on the button that the totals are being worked out, and neither pays nor keeps a press made meanwhile", async () => {
    const shop = fakeShop();
    open();
    await payable();
    const button = payButton();
    const label = button.textContent;
    const answers: (() => void)[] = [];
    shop.answer = (asked) => new Promise((resolve) => answers.push(() => resolve(json(200, shop.quote(asked)))));
    fireEvent.change(box("Postal code"), { target: { value: "T2P 1J9" } });
    expect(button.textContent).toBe("Updating totals…");
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(button.textContent).toBe("Updating totals…");
    answers[0]!();
    await payable();
    expect(button.textContent).toBe(label);
    await pass(1000);
    expect(shop.payments).toBe(0);
  });

  it("goes to the phone and the name of whoever picks the order up", async () => {
    const shop = fakeShop();
    shop.settings = { pickupInstructions: "Weekdays 4-7 pm" };
    savedAddress({ firstName: "", lastName: "" });
    open();
    fireEvent.click(await screen.findByRole("radio", { name: /Pick up in Calgary/ }));
    await pressPay();
    const phone = () => box("Phone number after +1");
    await focused(phone);
    expect(listedProblems().map((a) => a.textContent)).toEqual(["Phone", "First name", "Last name"]);
    for (const el of [phone(), box("First name"), box("Last name")]) {
      expect(el.getAttribute("aria-required")).toBe("true");
      expect(el.getAttribute("aria-invalid")).toBe("true");
    }
    expect(description(phone())).toEqual(["Required for pickup"]);
    expect(description(box("First name"))).toEqual(["Required"]);

    fireEvent.change(phone(), { target: { value: "4165550123" } });
    await pressPay();
    await focused(() => box("First name"));
  });

  it("marks the boxes that must be filled in, and not the optional ones", async () => {
    fakeShop();
    open();
    await payable();
    for (const name of ["Email", "First name", "Last name", "Address", "City", "Postal code"])
      expect(box(name).getAttribute("aria-required")).toBe("true");
    for (const name of ["Phone number after +1", "Apartment, suite, etc. (optional)"])
      expect(box(name).getAttribute("aria-required")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks for the state of a US address, chosen by nobody else, and shows the totals meanwhile", async () => {
    const shop = fakeShop();
    open();
    await payable();
    fireEvent.change(screen.getByRole("combobox", { name: "Country" }), { target: { value: "US" } });
    fireEvent.change(box("City"), { target: { value: "Los Angeles" } });
    fireEvent.change(box("ZIP code"), { target: { value: "90001" } });
    const state = screen.getByRole<HTMLSelectElement>("combobox", { name: "State" });
    expect(state.selectedOptions[0]!.textContent).toBe("Choose a state");
    await pass(1000);
    expect(shop.quotes.at(-1)).toMatchObject({ country: "US", province: "WA" }); // a real one: the API prices no empty state
    await total("58.99");
    await pressPay();
    await focused(() => state);
    expect(listedProblems().map((a) => a.textContent)).toEqual(["State"]);
    expect(shop.payments).toBe(0);

    fireEvent.change(state, { target: { value: "WA" } });
    const [error, note] = description(box("ZIP code"));
    expect(error).toBe("Not in this state");
    expect(note).toContain("90001 is in California, but the state chosen is Washington.");
    fireEvent.change(state, { target: { value: "CA" } });
    expect(box("ZIP code").getAttribute("aria-invalid")).toBeNull();
    await pressPay();
    await confirmed();
    expect(shop.sent.find((s) => s.path === "/checkout/intent")!.body).toMatchObject({ shipping: { province: "CA" } });
  });

  it("describes a postal code from another province by its error and by the note that explains it", async () => {
    fakeShop();
    savedAddress({ province: "BC" });
    open();
    await payable();
    const [error, note] = description(box("Postal code"));
    expect(error).toBe("Not in this province");
    expect(note).toContain("T2G 0K6 is in Alberta");
  });
});

describe("Checkout, when the totals can't be loaded", () => {
  const unreachable = () => {
    throw new TypeError("Failed to fetch");
  };

  it("says so by the Pay button until the shop answers again, which it finds out by itself", async () => {
    const shop = fakeShop();
    shop.quote = unreachable;
    open();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Can't reach the shop server.");
    expect(payButton().getAttribute("aria-describedby")).toBe(alert.id);
    await pass(10_000);
    expect(screen.getByRole("alert")).toBe(alert); // the same message through each try: it is announced once
    shop.quote = totals;
    await pass(10_000);
    await payable();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tries again at once when asked to", async () => {
    const shop = fakeShop();
    shop.quote = unreachable;
    open();
    const again = await screen.findByRole("button", { name: "Try again" });
    shop.quote = totals;
    fireEvent.click(again);
    await payable();
  });

  it("leaves a refusal that asking again won't change to the buyer", async () => {
    const shop = fakeShop();
    shop.quoteStatus = 400;
    open();
    await screen.findByRole("button", { name: "Try again" });
    const asked = shop.quotes.length;
    await pass(30_000);
    expect(shop.quotes).toHaveLength(asked);
  });
});
