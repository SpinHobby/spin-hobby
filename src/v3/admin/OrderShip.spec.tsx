import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Order } from "../types";
import { OrderDrawer, type Ctx } from "./Screens";

vi.mock("../../lib/api", async (original) => ({ ...(await original<object>()), api: vi.fn() }));

const ORDER = {
  id: 7,
  status: "paid",
  provider: "square",
  subtotal_cents: 5000,
  shipping_cents: 899,
  tax_cents: 101,
  total_cents: 6000,
  shipping_method: "standard",
  tracking_number: null,
  carrier: null,
  shipped_at: null,
  billing_email: "buyer@example.com",
  created_at: "2026-12-20T18:00:00.000Z",
  actions: ["ship"],
  items: [],
} as unknown as Order;

/** Marks the order shipped in its drawer and returns the message that follows. */
const ship = async (customerEmailed: boolean) => {
  vi.mocked(api).mockImplementation((path) =>
    Promise.resolve(String(path).endsWith("/ship") ? { success: true, customerEmailed } : { order: ORDER }),
  );
  const flash = vi.fn();
  const ctx = { isOwner: true, flash, setData: vi.fn(), data: { orders: [ORDER], products: [] } } as unknown as Ctx;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OrderDrawer ctx={ctx} o={ORDER} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText(/tracking/i), { target: { value: "TRACK-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Mark shipped" }));
  await waitFor(() => expect(flash).toHaveBeenCalledOnce());
  return flash.mock.calls[0][0];
};

beforeEach(() => vi.mocked(api).mockReset());
afterEach(cleanup);

describe("marking an order shipped", () => {
  it("says the customer was emailed", async () => {
    expect(await ship(true)).toBe("Order #7 marked shipped · customer emailed");
  });

  it("says when no email went out", async () => {
    expect(await ship(false)).toBe("Order #7 marked shipped · no email sent (check the email settings)");
  });
});
