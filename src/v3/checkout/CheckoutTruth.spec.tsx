// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { OrderConfirmation } from "./CheckoutTruth";
import type { ConfirmedOrder } from "./orderConfirmation";

const EMAIL = "buyer@example.com";
const pickup = { shipTo: null, pickup: { firstName: "Hana", lastName: "Sato", instructions: "Weekdays 4-7 pm" } };

/** What the card's Delivery column says for the order the server answered with. */
function deliveryColumn(overrides: Partial<ConfirmedOrder>) {
  const order: ConfirmedOrder = {
    id: 7,
    status: "paid",
    stage: "to_ship",
    subtotalCents: 5000,
    discountCode: null,
    discountCents: 0,
    shippingCents: 899,
    taxCents: 295,
    totalCents: 6194,
    refundedCents: 0,
    items: [],
    shipTo: {
      firstName: "Hana",
      lastName: "Sato",
      address1: "1 Test St",
      address2: null,
      city: "Edmonton",
      province: "AB",
      postalCode: "T5J 0N3",
      country: "CA",
    },
    delivery: { method: "standard", carrier: "Canada Post", service: "Expedited Parcel", days: 3 },
    pickup: null,
    ...overrides,
  };
  const client = new QueryClient();
  client.setQueryData(["orders", "confirmation", order.id, EMAIL], order);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <OrderConfirmation orderId={order.id} email={EMAIL} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.getByRole("heading", { name: "Delivery" }).parentElement!.textContent;
}

describe("the confirmation card's totals", () => {
  afterEach(cleanup);
  const rows = () => [...document.querySelectorAll(".co-row")].map((r) => [...r.children].map((c) => c.textContent));

  it("names a free-shipping code in words, with no amount off", () => {
    deliveryColumn({ discountCode: "SHIPFREE", freeShippingCode: true, shippingCents: 0, taxCents: 250, totalCents: 5250 });
    expect(rows()).toEqual([
      ["Subtotal", "$50.00 CAD"],
      ["Code (SHIPFREE)", "Free shipping"],
      ["Shipping", "Free"],
      ["Tax", "$2.50 CAD"],
      ["Total paid", "$52.50 CAD"],
    ]);
  });

  it("is as before for a code with money off, and for no code", () => {
    deliveryColumn({ discountCode: "SPRING10", discountCents: 500 });
    expect(rows()[1]).toEqual(["Discount (SPRING10)", "−$5.00 CAD"]);
    cleanup();
    deliveryColumn({});
    expect(rows().map((r) => r[0])).toEqual(["Subtotal", "Shipping", "Tax", "Total paid"]);
  });
});

describe("the confirmation card's Delivery column", () => {
  afterEach(cleanup);

  it("gives the courier's time, or the pickup promise, for an ordinary order", () => {
    expect(deliveryColumn({})).toContain("3 business days, tracked");
    cleanup();
    expect(deliveryColumn({ ...pickup, stage: "to_pick_up" })).toContain("We'll email you when it's ready to collect");
  });

  it("promises no delivery time for an order paid after it was cancelled", () => {
    const shipped = deliveryColumn({ afterCancel: true });
    expect(shipped).toContain("either way: your tracking once it ships, or a full refund");
    expect(shipped).not.toContain("business days");
    cleanup();
    expect(deliveryColumn({ ...pickup, afterCancel: true })).toContain("either way: when it is ready to collect, or a full refund");
  });

  it("says where the order stands once it was cancelled or is ready to collect", () => {
    expect(deliveryColumn({ status: "refunded", stage: "cancelled", refundedCents: 6194 })).toContain("This order was cancelled");
    cleanup();
    expect(deliveryColumn({ ...pickup, stage: "ready_for_pickup" })).toContain("It's ready to pick up in Calgary");
  });

  it("keeps the courier's time for an order on its way", () => {
    expect(deliveryColumn({ status: "shipped", stage: "shipped" })).toContain("3 business days, tracked");
  });
});
