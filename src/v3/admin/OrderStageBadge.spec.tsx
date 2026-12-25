import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { AccountActivity, type Activity } from "./AccountActivity";
import { AuditScreen } from "./Audit";
import type { OrderStatusFields } from "./orderStage";

vi.mock("../../lib/api", () => ({ api: vi.fn(), apiBlob: vi.fn() }));

// 'refunded' is the database's status for both: only the stage tells an order staff cancelled from a plain refund
const CASES: [string, OrderStatusFields, string][] = [
  ["an order staff cancelled after payment", { status: "refunded", stage: "cancelled", stage_label: "Cancelled" }, "CANCELLED"],
  ["a plain refund", { status: "refunded", stage: "refunded", stage_label: "Refunded" }, "REFUNDED"],
  ["a pickup order", { status: "paid", stage: "to_pick_up", stage_label: "To pick up" }, "TO PICK UP"],
  ["an older server's order, without a stage", { status: "refunded" }, "REFUNDED"],
];
const amounts = { subtotal_cents: 5000, shipping_cents: 0, tax_cents: 250, total_cents: 5250, refunded_cents: 0 };

afterEach(cleanup);

describe.each(CASES)("%s", (_what, order, label) => {
  it(`reads ${label} in Admin > Audit > Sales records, and the CSV keeps the raw status`, async () => {
    const report = {
      from: "2026-12-01",
      to: "2026-12-31",
      totals: {
        orders: 1,
        subtotalCents: 5000,
        shippingCents: 0,
        taxCents: 250,
        grossCents: 5250,
        refunds: 0,
        refundedCents: 0,
        netCents: 5250,
      },
      taxByRegion: [],
      orders: [
        {
          ...order,
          ...amounts,
          id: 41,
          paid_at: "2026-12-10T18:00:00.000Z",
          provider: "square",
          country: "CA",
          province: "AB",
          billing_email: "fan@example.com",
        },
      ],
      refunds: [],
    };
    vi.mocked(api).mockImplementation(((path: string) =>
      Promise.resolve(path.startsWith("/admin/audit/sales") ? report : { receipts: [] })) as typeof api);
    let csv: Blob | undefined;
    // jsdom has neither
    Object.assign(URL, { createObjectURL: (blob: Blob) => ((csv = blob), "blob:csv"), revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuditScreen isOwner canEdit flash={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Sales records" }));
    expect((await screen.findByText(label)).className).toBe("sh-badge");
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect((await csv!.text()).split("\n")[1]).toContain(`2026-12-10T18:00:00.000Z,${order.status},square`);
  });

  it(`reads ${label} in the account's activity`, () => {
    const activity = {
      orders: [
        {
          ...order,
          ...amounts,
          id: 41,
          provider: "square",
          shipping_method: "standard",
          shipping_address: null,
          tracking_number: null,
          carrier: null,
          created_at: "2026-12-10T18:00:00.000Z",
          guest: false,
          items: [],
          events: [],
        },
      ],
    } as unknown as Activity;
    render(<AccountActivity tab="orders" activity={activity} email="fan@example.com" />);
    expect(screen.getByRole("button", { name: /#41/ }).textContent).toContain(label);
  });
});
