import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import OrderStatus from "./OrderStatus";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

afterEach(cleanup);

const ORDER = {
  id: 41,
  status: "paid",
  stage: "to_ship",
  createdAt: "2026-12-10T18:00:00.000Z",
  shippingMethod: "standard",
  subtotalCents: 5000,
  discountCode: null as string | null,
  discountCents: 0,
  shippingCents: 899,
  taxCents: 295,
  totalCents: 6194,
  refundedCents: 0,
  carrier: null,
  trackingNumber: null,
  shippedAt: null,
  shipTo: { city: "Edmonton", province: "AB", country: "CA" },
  items: [],
  events: [],
};

/** The totals of the order that was looked up, as [label, value]. */
async function totals(changes: Partial<typeof ORDER> & { freeShippingCode?: boolean }) {
  vi.mocked(api).mockResolvedValue({ order: { ...ORDER, ...changes } });
  render(
    <MemoryRouter initialEntries={["/order-status?order=41"]}>
      <OrderStatus />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "buyer@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "Find my order" }));
  const list = (await screen.findByText("Subtotal")).closest("dl")!;
  return [...list.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]);
}

describe("an order's totals on Order status", () => {
  it("names a free-shipping code in words, with no amount off", async () => {
    const rows = await totals({ discountCode: "SHIPFREE", freeShippingCode: true, shippingCents: 0, taxCents: 250, totalCents: 5250 });
    expect(rows).toEqual([
      ["Subtotal", "$50.00 CAD"],
      ["Code (SHIPFREE)", "Free shipping"],
      ["Shipping (standard)", "Free"],
      ["Tax", "$2.50 CAD"],
      ["Total", "$52.50 CAD"],
    ]);
  });

  it("has no such row for a code with money off, nor without a code", async () => {
    const off = await totals({ discountCode: "SPRING10", discountCents: 500 });
    expect(off.map(([label]) => label)).toEqual(["Subtotal", "Discount (SPRING10)", "Shipping (standard)", "Tax", "Total"]);
    cleanup();
    const plain = await totals({});
    expect(plain.map(([label]) => label)).toEqual(["Subtotal", "Shipping (standard)", "Tax", "Total"]);
  });
});
