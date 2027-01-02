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
const update = vi.fn();
const onClose = vi.fn();
const open = (button: "Refund" | "Cancel order", order: Partial<StagedOrder> = {}, label: Label | null = LABEL) => {
  const o = { id: 7, status: "paid", provider: "square", total_cents: 6000, actions: ["refund", "cancel"], ...order } as Order;
  render(
    <OrderMoneyActions order={o} label={unusedLabel(o, label)} isOwner disabled={false} flash={flash} update={update} onClose={onClose} />,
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api).mockReset();
});
afterEach(cleanup);

describe("the request key of a refund or cancel", () => {
  const LOST = Object.assign(new Error("Can't reach the shop server."), { status: 0 });
  const answer = (code: string | undefined, message = "No") => Object.assign(new Error(message), { status: 409, payload: { code } });
  const sent = () => vi.mocked(api).mock.calls.map(([, init]) => JSON.parse(init!.body as string));
  const press = () => fireEvent.click(screen.getByRole("button", { name: /efund \$/ }));
  const part = (amount: string) => {
    fireEvent.click(screen.getByLabelText(/Part of it/));
    fireEvent.change(screen.getByLabelText(/Amount to refund/), { target: { value: amount } });
  };
  /** Presses the button and waits for the message in the window. */
  const pressAndRead = async () => {
    press();
    return (await screen.findByRole("alert")).textContent;
  };

  it.each([
    ["a lost answer", LOST],
    ["an unconfirmed refund", answer("REFUND_UNCONFIRMED")],
    ["a refund still on its way", answer("REFUND_PENDING")],
  ])("stays the same after %s, also for another amount", async (_what, error) => {
    open("Refund");
    part("10");
    vi.mocked(api).mockRejectedValueOnce(error).mockResolvedValueOnce({ status: "paid", amountCents: 2500 });
    await pressAndRead();
    part("25");
    press();
    await waitFor(() => expect(flash).toHaveBeenCalledOnce());
    const [first, second] = sent();
    expect([first.amountCents, second.amountCents]).toEqual([1000, 2500]);
    expect(second.requestKey).toBe(first.requestKey);
  });

  it("says an earlier refund went through, reads the order again and asks for the next amount anew, as a new request", async () => {
    open("Refund");
    part("10");
    vi.mocked(api).mockRejectedValueOnce(LOST);
    await pressAndRead();
    part("25");
    vi.mocked(api).mockRejectedValueOnce(answer("EARLIER_REFUND_COMPLETED", "An earlier refund of $10.00 went through."));
    press();
    await screen.findByText("An earlier refund of $10.00 went through.");
    expect(update).toHaveBeenCalledOnce();
    expect(flash).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/Amount to refund/) as HTMLInputElement).value).toBe("");
    expect(sent()).toHaveLength(2); // nothing is sent until staff decide again

    part("15");
    vi.mocked(api).mockResolvedValueOnce({ status: "paid", amountCents: 1500, customerEmailed: true });
    press();
    await waitFor(() => expect(flash).toHaveBeenCalledWith("Refund issued via Square · $15.00 refunded · customer emailed"));
    const keys = sent().map((b) => b.requestKey);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it.each(["Refund", "Cancel order"] as const)("%s: after a certain refusal the next press is sent as a new request", async (button) => {
    open(button);
    vi.mocked(api).mockRejectedValueOnce(answer(undefined, "Square is not configured."));
    expect(await pressAndRead()).toBe("Square is not configured.");
    // the new request's own answer is lost: the next press repeats that one, not a third
    vi.mocked(api).mockRejectedValueOnce(answer("REFUND_REFUSED")).mockRejectedValueOnce(LOST);
    press();
    await screen.findByText(LOST.message);
    vi.mocked(api).mockResolvedValueOnce({ status: "refunded", amountCents: 6000 });
    press();
    await waitFor(() => expect(flash).toHaveBeenCalledOnce());
    const keys = sent().map((b) => b.requestKey);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys[3]).toBe(keys[2]);
  });

  it("reads the order again when the window is closed on a lost answer", async () => {
    open("Refund");
    vi.mocked(api).mockRejectedValueOnce(LOST);
    await pressAndRead();
    fireEvent.click(screen.getByRole("button", { name: "Don't refund" }));
    expect(update).toHaveBeenCalledOnce();
  });
});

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

describe("items only a person can count", () => {
  const GONE =
    "Blue Figure is no longer in our own stock list, so trying again can't add it. Correct its count in Square or Admin > Products.";
  const BY_HAND = "count by hand in Square or Admin > Products: Blue Figure";
  const refund = async (answer: object) => {
    open("Refund", {}, null);
    vi.mocked(api).mockResolvedValue({ status: "refunded", customerEmailed: true, restocked: false, ...answer });
    fireEvent.click(screen.getByRole("button", { name: "Refund $60.00" }));
    await waitFor(() => expect(flash).toHaveBeenCalledOnce());
    return flash.mock.calls[0][0] as string;
  };
  const putBack = async (answer: object) => {
    const order = { id: 7, status: "refunded", total_cents: 6000, actions: ["restock"] } as unknown as Order;
    render(<OrderMoneyActions order={order} isOwner disabled={false} flash={flash} update={update} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Put items back on sale" }));
    vi.mocked(api).mockResolvedValue({ status: "refunded", restocked: false, ...answer });
    fireEvent.click(screen.getByRole("button", { name: "Put back on sale" }));
    await waitFor(() => expect(flash).toHaveBeenCalledOnce());
    return flash.mock.calls[0][0] as string;
  };

  it("are named, and nobody is told to try again once the rest is back", async () => {
    const answer = { restockError: GONE, handCount: { items: ["Blue Figure"], othersBack: true } };
    expect(await refund(answer)).toBe(`Refund issued via Square · any other items are back on sale · ${BY_HAND} · customer emailed`);
    cleanup();
    flash.mockClear();
    expect(await putBack(answer)).toBe(`Order #7: any other items are back on sale · ${BY_HAND}`);
  });

  it("are named beside Square's refusal, which can be tried again", async () => {
    const error = `Square is down. ${GONE}`;
    const answer = { restockError: error, handCount: { items: ["Blue Figure"], othersBack: false } };
    expect(await refund(answer)).toBe(
      `Refund issued via Square · our own stock is back, Square's count is NOT (${error}); press "Put items back on sale" to try Square again · ${BY_HAND} · customer emailed`,
    );
    cleanup();
    flash.mockClear();
    expect(await putBack(answer)).toBe(`Our own stock is back; Square's count is NOT (${error}). Try Square again later, and ${BY_HAND}`);
  });

  it("leave the words as they were when there are none", async () => {
    expect(await refund({ restockError: "Square is down." })).toContain(
      `our own stock is back, Square's count is NOT (Square is down.); press "Put items back on sale" to try again · customer emailed`,
    );
    cleanup();
    flash.mockClear();
    expect(await putBack({ restockError: "Square is down." })).toBe(
      "Our own stock is back; Square's count is NOT (Square is down.). Try again later.",
    );
  });
});
