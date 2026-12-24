import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Order } from "../types";
import { OrderLabel } from "./OrderLabel";
import type { StagedOrder } from "./orderStage";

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
const QUOTE = {
  shipmentId: "shp_1",
  parcel: { weightG: 650, lengthCm: 30, widthCm: 20, heightCm: 15 },
  rates: [
    { id: "r1", carrier: "Canada Post", service: "Expedited Parcel", cents: 1680, days: 3 },
    { id: "r2", carrier: "Canada Post", service: "Xpresspost", cents: 2410, days: 1 },
  ],
};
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
  vi.clearAllMocks();
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith("/rates")) return QUOTE;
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
