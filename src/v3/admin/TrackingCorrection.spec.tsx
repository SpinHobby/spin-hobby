import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Order } from "../types";
import type { AdminData } from "./data";
import { OrderDrawer, type Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn(), apiBlob: vi.fn() }));

const ORDER = {
  id: 7,
  status: "shipped",
  stage: "shipped",
  actions: ["refund"],
  provider: "square",
  billing_email: "fan@example.com",
  billing_address: null,
  shipping_address: { firstName: "Aki", lastName: "Tanaka" },
  shipping_method: "standard",
  shipping_cents: 899,
  tax_cents: 0,
  total_cents: 4799,
  created_at: "2026-12-10T18:00:00.000Z",
  carrier: "UPS",
  tracking_number: "WRONG1",
  order_items: [],
} as unknown as Order;

/** The order as the server has it, and whether its email goes out. */
let saved: Order;
let emailWorks: boolean;
const flash = vi.fn();
const posts = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method === "POST")
    .map(([path, init]) => [path, JSON.parse(init!.body as string)]);

function Drawer() {
  const [data, setData] = useState({ orders: [saved] } as AdminData);
  return <OrderDrawer ctx={{ data, setData, flash, isOwner: true } as unknown as Ctx} o={data.orders[0]} onClose={vi.fn()} />;
}
const show = (order: Partial<Order> = {}) => {
  saved = { ...ORDER, ...order };
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Drawer />
    </QueryClientProvider>,
  );
};
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  emailWorks = true;
  vi.clearAllMocks();
  vi.mocked(api).mockImplementation((async (path: string, init?: RequestInit) => {
    if (path.endsWith("/tracking")) {
      const body = JSON.parse(init!.body as string);
      const changed = body.trackingNumber !== saved.tracking_number || body.carrier !== saved.carrier;
      saved = { ...saved, tracking_number: body.trackingNumber, carrier: body.carrier };
      return { success: true, changed, customerEmailed: body.emailCustomer && emailWorks };
    }
    if (path === "/admin/orders/7") return { order: saved };
    throw new Error("not in this test");
  }) as typeof api);
});
afterEach(cleanup);

describe("Correct tracking in the order drawer", () => {
  it("starts from the saved tracking, saves the right one and emails the buyer", async () => {
    show();
    press("Correct tracking");
    expect((screen.getByLabelText("Carrier") as HTMLSelectElement).value).toBe("UPS");
    const number = screen.getByLabelText("Tracking number") as HTMLInputElement;
    expect(number.value).toBe("WRONG1");
    expect((screen.getByLabelText("Email the buyer the tracking again") as HTMLInputElement).checked).toBe(true);

    fireEvent.change(number, { target: { value: " RIGHT2 " } });
    fireEvent.change(screen.getByLabelText("Carrier"), { target: { value: "Canada Post" } });
    press("Save");
    await waitFor(() => expect(flash).toHaveBeenCalledWith("Order #7 tracking corrected · customer emailed"));
    expect(posts()).toEqual([["/admin/orders/7/tracking", { trackingNumber: "RIGHT2", carrier: "Canada Post", emailCustomer: true }]]);
    expect(screen.getByText(/RIGHT2/)).toBeTruthy();
    expect(screen.queryByLabelText("Tracking number")).toBeNull();
  });

  it("says so when the email did not go out, and keeps the form to try again", async () => {
    emailWorks = false;
    show();
    press("Correct tracking");
    press("Save");
    await waitFor(() =>
      expect(flash).toHaveBeenCalledWith("Order #7 tracking is unchanged · no email sent (check the email settings, then save it again)"),
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("emails nobody with the box unticked, sends nothing without a number, and Cancel changes nothing", async () => {
    show();
    press("Correct tracking");
    fireEvent.change(screen.getByLabelText("Tracking number"), { target: { value: " " } });
    press("Save");
    expect(flash).toHaveBeenCalledWith("Add a tracking number first");
    press("Cancel");
    expect(posts()).toEqual([]);

    press("Correct tracking");
    fireEvent.change(screen.getByLabelText("Tracking number"), { target: { value: "RIGHT3" } });
    fireEvent.click(screen.getByLabelText("Email the buyer the tracking again"));
    press("Save");
    await waitFor(() => expect(flash).toHaveBeenCalledWith("Order #7 tracking corrected · customer not emailed"));
    expect(posts()[0][1]).toMatchObject({ emailCustomer: false });
  });

  it.each([
    ["an order not shipped yet", { status: "paid", stage: "to_ship", actions: ["ship"], tracking_number: null }],
    ["a pickup order", { stage: "picked_up", delivery_method: "pickup", tracking_number: null }],
    ["a refunded order", { status: "refunded", stage: "refunded", actions: [] }],
  ])("is not offered on %s", (_what, order) => {
    show(order as Partial<Order>);
    expect(screen.queryByRole("button", { name: "Correct tracking" })).toBeNull();
  });
});
