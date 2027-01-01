import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Order } from "../types";
import type { AdminData } from "./data";
import { DashboardScreen, type Ctx } from "./Screens";

vi.mock("../../lib/api", async (original) => ({ ...(await original<object>()), api: vi.fn(), apiBlob: vi.fn() }));
// the dashboard's other cards load their own numbers
beforeEach(() => void vi.mocked(api).mockRejectedValue(new Error("not in this test")));
afterEach(cleanup);

/** Order `id`, placed on that day of December. */
const order = (id: number, more: Partial<Order> = {}) =>
  ({
    id,
    status: "paid",
    billing_email: `fan${id}@example.com`,
    shipping_address: null,
    billing_address: null,
    order_items: [],
    total_cents: 1000,
    created_at: `2026-12-${String(id).padStart(2, "0")}T18:00:00.000Z`,
    ...more,
  }) as unknown as Order;
const NEWEST_FIRST = [8, 7, 6, 5, 4, 3, 2, 1].map((id) => order(id));

const go = vi.fn();
const show = (orders: Order[], toShipTotal: number | null, loading = false) => {
  const data = { dashboard: null, orders, toShipTotal, loading, products: [], events: [], errors: [] } as unknown as AdminData;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DashboardScreen ctx={{ data, go, flash: vi.fn(), isOwner: false } as unknown as Ctx} />
    </QueryClientProvider>,
  );
};
const listed = () => screen.queryAllByText(/^#\d+$/).map((e) => e.textContent);
const NOTHING = "Nothing waiting to ship. Nice.";

describe("the dashboard's Orders to ship card", () => {
  it("lists the six oldest, oldest first, and links to the rest", () => {
    show(NEWEST_FIRST, 8);
    expect(listed()).toEqual(["#1", "#2", "#3", "#4", "#5", "#6"]);
    fireEvent.click(screen.getByRole("button", { name: /^2 more to ship/ }));
    expect(go).toHaveBeenCalledWith("Orders", { orderTab: "To ship" });
  });

  it("counts every waiting order, also those that were not loaded", () => {
    show(NEWEST_FIRST, 130);
    expect(screen.getByRole("button", { name: /^124 more to ship/ })).toBeTruthy();
  });

  it("leaves out an order shipped in the admin since it loaded", () => {
    show([order(2), order(1, { status: "shipped" })], 2);
    expect(listed()).toEqual(["#2"]);
    expect(screen.queryByText(/more to ship/)).toBeNull();
  });

  it("says nothing is waiting only when the shop answered so", () => {
    show([], 0);
    expect(screen.getByText(NOTHING)).toBeTruthy();
    cleanup();
    show([], null);
    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(screen.getByText("The orders could not load.")).toBeTruthy();
    cleanup();
    show([], null, true);
    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(screen.queryByText("The orders could not load.")).toBeNull();
  });
});
