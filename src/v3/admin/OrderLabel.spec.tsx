import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Order } from "../types";
import { OrderLabel } from "./OrderLabel";
import type { StagedOrder } from "./orderStage";
import type { Rate } from "./shippingLabel";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const LABEL = {
  status: "bought",
  shipmentId: "shp_1",
  rateId: "r2",
  carrier: "Canada Post",
  service: "Xpresspost",
  costCents: 2410,
  trackingNumber: "TRACK-1",
  labelUrl: "https://labels.example/1.png",
};
const QUOTE: { shipmentId: string; parcel: object; rates: Rate[] } = {
  shipmentId: "shp_1",
  parcel: { weightG: 650, lengthCm: 30, widthCm: 20, heightCm: 15 },
  rates: [
    { id: "r1", carrier: "Canada Post", service: "Expedited Parcel", cents: 1680, days: 3 },
    { id: "r2", carrier: "Canada Post", service: "Xpresspost", cents: 2410, days: 1 },
  ],
};
/** What the couriers offer. */
let quote: typeof QUOTE;
/** What the server says of the order's label; a purchase changes it as the real one would. */
let answer: { canBuy: boolean; label: object | null };
/** The next purchase fails with this, and leaves the label not confirmed. */
let failure: string | null;
const sent = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method)
    .map(([path, init]) => [path, init?.body && JSON.parse(init.body as string)]);

const onLabel = vi.fn();
const flash = vi.fn();
const show = (order: Partial<StagedOrder> = {}, isOwner = true) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OrderLabel
        o={{ id: 7, status: "paid", actions: ["ship"], shipping_address: { city: "Edmonton" }, ...order } as Order}
        isOwner={isOwner}
        flash={flash}
        onLabel={onLabel}
      />
    </QueryClientProvider>,
  );
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  answer = { canBuy: true, label: null };
  failure = null;
  quote = QUOTE;
  vi.clearAllMocks();
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith("/rates")) return quote;
    if (!path.endsWith("/buy")) return answer;
    answer = { canBuy: false, label: failure ? { ...LABEL, status: "buying", trackingNumber: null, labelUrl: null } : LABEL };
    if (failure) throw new Error(failure);
    return { label: LABEL };
  });
});
afterEach(cleanup);

describe("Buy label in the order drawer", () => {
  it("buys only after the price is confirmed, then opens the label and fills in the Ship step", async () => {
    show();
    await press("Buy label");
    await screen.findByText("Canada Post Expedited Parcel · $16.80");
    fireEvent.click(screen.getByLabelText(/Xpresspost/));
    await press("Continue with $24.10");
    screen.getByRole("dialog", { name: "Buy this label for $24.10?" });
    expect(sent()).toEqual([["/admin/orders/7/shipping-label/rates", undefined]]);

    await press("Buy for $24.10");
    const link = await screen.findByRole("link", { name: "Open label" });
    expect(link.getAttribute("href")).toBe(LABEL.labelUrl);
    expect(sent()[1]).toEqual(["/admin/orders/7/shipping-label/buy", { shipmentId: "shp_1", rateId: "r2", cents: 2410 }]);
    expect(onLabel).toHaveBeenCalledWith("Canada Post", "TRACK-1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Buy label" })).toBeNull();
  });

  it("buys nothing when the owner stops at the price", async () => {
    show();
    await press("Buy label");
    await press("Continue with $16.80");
    await press("Not now");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent()).toHaveLength(1);
  });

  it("starts on the courier the buyer chose at checkout", async () => {
    show({ shipping_carrier: "Canada Post", shipping_service: "Xpresspost" });
    await press("Buy label");
    await screen.findByRole("button", { name: "Continue with $24.10" });
    screen.getByText("1 business day · chosen by the buyer at checkout");
  });

  /** The dialog for an order placed so, when the couriers offer `rates`: its words, and the button that goes on. */
  const dialogFor = async (order: Partial<StagedOrder>, rates = QUOTE.rates) => {
    quote = { ...QUOTE, rates };
    show(order);
    await press("Buy label");
    const dialog = await screen.findByRole("dialog", { name: "Label for order #7" });
    const next = within(dialog).getByRole<HTMLButtonElement>("button", { name: /^(Continue with|Choose a courier)/ });
    return { text: dialog.textContent, next };
  };
  const FLAT_EXPRESS = {
    shipping_method: "express",
    shipping_cents: 1999,
    shipping_carrier: "Spin Hobby",
    shipping_service: "Express",
  } as const;

  it.each([
    ["at the flat price", FLAT_EXPRESS],
    ["before couriers were saved", { ...FLAT_EXPRESS, shipping_carrier: null, shipping_service: null }],
  ])("starts on the fewest days for an Express order placed %s, and says why", async (_, order) => {
    const { text, next } = await dialogFor(order);
    expect(text).toContain("Shipping paid by the buyer: Express · $19.99");
    expect(text).toContain(
      "The buyer paid for Express shipping. No courier was saved with the order. The one with the fewest days is selected.",
    );
    expect(next.textContent).toBe("Continue with $24.10");
  });

  it("takes the cheaper of two equally fast couriers, and never one that does not say its days", async () => {
    const { next } = await dialogFor(FLAT_EXPRESS, [
      { id: "r1", carrier: "Canpar", service: "Ground", cents: 1102, days: null },
      { id: "r2", carrier: "UPS", service: "Standard", cents: 1890, days: 2 },
      { id: "r3", carrier: "FedEx", service: "2 Day", cents: 2600, days: 2 },
    ]);
    expect(next.textContent).toBe("Continue with $18.90");
  });

  it("selects none for Express when no courier says its days, until the owner chooses", async () => {
    const { text, next } = await dialogFor(
      FLAT_EXPRESS,
      QUOTE.rates.map((r) => ({ ...r, days: null })),
    );
    expect(text).toContain("No courier says how many days it takes, so none is selected.");
    expect(next.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Xpresspost/));
    await press("Continue with $24.10");
    screen.getByRole("dialog", { name: "Buy this label for $24.10?" });
  });

  it("says when the courier the buyer chose is no longer offered", async () => {
    const chosen = { shipping_carrier: "UPS", shipping_service: "Standard", shipping_cents: 1890 };
    const standard = await dialogFor({ ...chosen, shipping_method: "standard" });
    expect(standard.text).toContain("UPS Standard, chosen at checkout, is not offered now. The cheapest is selected.");
    expect(standard.next.textContent).toBe("Continue with $16.80");
    cleanup();
    const express = await dialogFor({ ...chosen, shipping_method: "express" });
    expect(express.text).toContain(
      "The buyer paid for Express shipping. UPS Standard, chosen at checkout, is not offered now. The one with the fewest days is selected.",
    );
    expect(express.next.textContent).toBe("Continue with $24.10");
  });

  it("starts on the cheapest for a flat Standard order, with nothing to explain", async () => {
    const { text, next } = await dialogFor({
      shipping_method: "standard",
      shipping_cents: 0,
      shipping_carrier: "Spin Hobby",
      shipping_service: "Standard",
    });
    expect(text).toContain("Shipping paid by the buyer: Standard · Free");
    expect(text).not.toMatch(/is selected|not offered/);
    expect(next.textContent).toBe("Continue with $16.80");
  });

  it("shows a purchase that was not confirmed, and finishes that same one", async () => {
    failure = "EasyPost did not confirm the purchase.";
    show();
    await press("Buy label");
    await press("Continue with $16.80");
    await press("Buy for $16.80");
    expect((await screen.findByRole("alert")).textContent).toBe(failure);
    await press("Not now");
    failure = null;
    await press("Finish buying");
    screen.getByRole("dialog", { name: "Finish buying this label?" });
    fireEvent.click(screen.getAllByRole("button", { name: "Finish buying" }).at(-1)!);
    await screen.findByRole("link", { name: "Open label" });
    expect(sent().at(-1)).toEqual(["/admin/orders/7/shipping-label/buy", { shipmentId: "shp_1", rateId: "r2", cents: 2410 }]);
  });

  it("shows staff a bought label but never the button", async () => {
    const { container, unmount } = show({}, false);
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(container.textContent).toBe("");
    unmount();
    answer = { canBuy: false, label: LABEL };
    show({}, false);
    await screen.findByRole("link", { name: "Open label" });
  });

  it("shows nothing while the server does not sell labels, and never asks about a pickup", async () => {
    answer = { canBuy: false, label: null };
    const { container, unmount } = show();
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    expect(container.textContent).toBe("");
    unmount();
    show({ delivery_method: "pickup" });
    expect(api).toHaveBeenCalledTimes(1);
  });
});

describe("the label of an order that is not going out", () => {
  const VOID = "A shipping label costing $24.10 was bought: void it at EasyPost to get that money back.";
  beforeEach(() => {
    answer = { canBuy: false, label: LABEL };
  });

  it.each([
    ["cancelled", { status: "refunded", stage: "cancelled" }],
    ["refunded", { status: "refunded", stage: "refunded" }],
  ] as const)("is marked not to be used once the order is %s, for staff too", async (what, order) => {
    const { container } = show({ ...order, actions: [] }, false);
    await screen.findByText("Do not use this label");
    expect(container.textContent).toContain(`Do not use this label: the order was ${what}. ${VOID}`);
  });

  it("is not marked while the order still ships, nor when it was refunded after shipping", async () => {
    show({ partly_refunded: true, refunded_cents: 500 });
    await screen.findByRole("link", { name: "Open label" });
    expect(screen.queryByText("Do not use this label")).toBeNull();
    cleanup();
    show({ status: "refunded", stage: "refunded", shipped_at: "2026-12-20T18:00:00.000Z", actions: [] });
    await screen.findByRole("link", { name: "Open label" });
    expect(screen.queryByText("Do not use this label")).toBeNull();
  });

  it("says a purchase EasyPost never confirmed may still have to be voided", async () => {
    answer = { canBuy: false, label: { ...LABEL, status: "buying", trackingNumber: null, labelUrl: null } };
    const { container } = show({ status: "refunded", stage: "cancelled", actions: [] });
    await screen.findByText("Do not use this label");
    expect(container.textContent).toContain("may have been bought (EasyPost has not confirmed it): if it was, void it at EasyPost");
  });
});
