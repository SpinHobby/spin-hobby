import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Order } from "../types";
import { OrderMoneyActions } from "./OrderMoneyActions";
import type { StagedOrder } from "./orderStage";
import { unusedLabel, type Label } from "./shippingLabel";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const LABEL: Label = {
  status: "bought",
  shipmentId: "shp_1",
  rateId: "r1",
  carrier: "Canpar",
  service: "Ground",
  costCents: 1102,
  trackingNumber: "TRACK-1",
  labelUrl: null,
};
const VOID = "A shipping label costing $11.02 was bought: void it at EasyPost to get that money back";

const flash = vi.fn();
const onClose = vi.fn();
const open = (button: "Refund" | "Cancel order", order: Partial<StagedOrder> = {}, label: Label | null = LABEL) => {
  const o = { id: 7, status: "paid", provider: "square", total_cents: 6000, actions: ["refund", "cancel"], ...order } as Order;
  render(
    <OrderMoneyActions order={o} label={unusedLabel(o, label)} isOwner disabled={false} flash={flash} update={vi.fn()} onClose={onClose} />,
  );
  fireEvent.click(screen.getByRole("button", { name: button }));
  return screen.getByRole("dialog");
};
/** Presses the dialog's button for `amount` and returns the message that follows. */
const confirm = async (amount: string, status: Order["status"] = "refunded") => {
  vi.mocked(api).mockResolvedValue({ status, customerEmailed: true });
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`efund \\${amount}$`) }));
  await waitFor(() => expect(flash).toHaveBeenCalledOnce());
  return flash.mock.calls[0][0] as string;
};

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("refunding or cancelling an order whose label is already bought", () => {
  it.each(["Refund", "Cancel order"] as const)("%s: says so before and after, and leaves the drawer open on the label", async (button) => {
    expect(open(button).textContent).toContain(`${VOID}.`);
    expect(await confirm("$60.00")).toContain(` · customer emailed · ${VOID}`);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("says nothing of it for a part refund: the order still ships", async () => {
    const dialog = open("Refund");
    fireEvent.click(screen.getByLabelText(/Part of it/));
    fireEvent.change(screen.getByLabelText(/Amount to refund/), { target: { value: "5" } });
    expect(dialog.textContent).not.toContain("EasyPost");
    expect(await confirm("$5.00", "paid")).not.toContain("EasyPost");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("says nothing of it once the parcel has left", async () => {
    const dialog = open("Refund", { status: "shipped", shipped_at: "2026-12-20T18:00:00.000Z", actions: ["refund"] });
    expect(dialog.textContent).not.toContain("EasyPost");
    expect(await confirm("$60.00")).not.toContain("EasyPost");
  });

  it("reads as before without a label", async () => {
    expect(open("Cancel order", {}, null).textContent).not.toContain("EasyPost");
    expect(await confirm("$60.00")).toBe("Order #7 cancelled and refunded · customer emailed");
    expect(onClose).toHaveBeenCalledOnce();
  });
});
