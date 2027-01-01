import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import type { OrderDetail } from "../types";
import { Orders } from "./Orders";

vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }));

afterEach(cleanup);

const ORDER: OrderDetail = {
  id: 41,
  status: "paid",
  stage: "to_ship",
  subtotal_cents: 5000,
  discount_code: null,
  discount_cents: 0,
  shipping_cents: 899,
  tax_cents: 295,
  total_cents: 6194,
  shipping_method: "standard",
  tracking_number: null,
  carrier: null,
  shipped_at: null,
  billing_email: "buyer@example.com",
  created_at: "2026-12-10T18:00:00.000Z",
  order_items: [],
  order_events: [],
};

/** The totals the order's drawer shows, as [label, value]. */
async function totals(changes: Partial<OrderDetail>) {
  const order = { ...ORDER, ...changes };
  vi.mocked(api).mockImplementation(((path: string) => Promise.resolve(path === "/orders" ? { items: [order] } : { order })) as typeof api);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Orders />
    </QueryClientProvider>,
  );
  fireEvent.click((await screen.findAllByText("#41"))[0]!);
  const subtotal = await within(await screen.findByRole("dialog")).findByText("Subtotal");
  return [...subtotal.closest("section")!.children].map((row) => [...row.children].map((c) => c.textContent));
}

describe("an order's totals in the account", () => {
  it("names a free-shipping code in words, with no amount off", async () => {
    const rows = await totals({
      discount_code: "SHIPFREE",
      free_shipping_code: true,
      shipping_cents: 0,
      tax_cents: 250,
      total_cents: 5250,
    });
    expect(rows).toEqual([
      ["Subtotal", "$50.00 CAD"],
      ["Code (SHIPFREE)", "Free shipping"],
      ["Shipping (Standard)", "Free"],
      ["Tax", "$2.50 CAD"],
      ["Total", "$52.50 CAD"],
    ]);
  });

  it("has no such row for a code with money off, nor without a code", async () => {
    const off = await totals({ discount_code: "SPRING10", discount_cents: 500 });
    expect(off.map(([label]) => label)).toEqual(["Subtotal", "Discount (SPRING10)", "Shipping (Standard)", "Tax", "Total"]);
    cleanup();
    const plain = await totals({});
    expect(plain.map(([label]) => label)).toEqual(["Subtotal", "Shipping (Standard)", "Tax", "Total"]);
  });
});
