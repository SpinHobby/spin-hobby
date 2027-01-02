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

describe("a long list of orders", () => {
  /** Opens the tab with this many orders, newest first, and gives the numbers listed (the phone's lines and the table list the same). */
  async function openWith(count: number) {
    const items = Array.from({ length: count }, (_, i) => ({ ...ORDER, id: 1000 - i }));
    vi.mocked(api).mockImplementation((() => Promise.resolve({ items })) as typeof api);
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Orders />
      </QueryClientProvider>,
    );
    await screen.findAllByText("#1000");
    return () => [...container.querySelectorAll(".acct-orders__lines [data-order]")].map((el) => el.textContent);
  }
  const more = () => screen.queryByRole("button", { name: "Show more orders" });

  it("shows 25 orders, and 25 more with each press until all are listed", async () => {
    const listed = await openWith(60);
    expect(listed()).toHaveLength(25);
    fireEvent.click(more()!);
    expect(listed()).toHaveLength(50);
    fireEvent.click(more()!);
    expect(listed()).toHaveLength(60);
    expect(listed().at(-1)).toBe("#941");
    expect(more()).toBeNull();
  });

  it("gives the keyboard focus to the first new order when the button goes", async () => {
    await openWith(30);
    more()!.focus();
    fireEvent.click(more()!);
    expect(document.activeElement?.textContent).toContain("#975");
  });

  it("has no button when every order is listed", async () => {
    await openWith(25);
    expect(more()).toBeNull();
  });
});
