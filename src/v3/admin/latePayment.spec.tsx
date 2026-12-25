import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import * as http from "../../lib/api";
import { OrderMoneyActions } from "./OrderMoneyActions";
import { cancelledUnpaidWords } from "./orderPayment";
import type { CancelledUnanswered, PaymentUnanswered, StagedOrder } from "./orderStage";
import { PaymentMark, PaymentNotice, UnansweredCancelWords } from "./PaymentWords";

/*
 * What the admin says once more is known of a payment: a person must settle it, nothing was taken, or the stock was short; and where
 * a refunded order's units went when an order whose stock was short still waited for them.
 */

const ASKED = "2026-12-20T18:00:00.000Z";
const REASON = "Square took $50.00 CAD for a $60.00 CAD order";

const order = (overrides: Partial<StagedOrder> = {}): StagedOrder => ({
  id: 149,
  status: "pending",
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
  created_at: ASKED,
  ...overrides,
});
const unanswered = (overrides: Partial<PaymentUnanswered> = {}) =>
  order({
    payment_unanswered: {
      since: ASKED,
      latest_attempt_at: ASKED,
      cancel_from: ASKED,
      provider: "square",
      in_progress: false,
      needs_person: false,
      reason: null,
      last_checked_at: null,
      alerted: false,
      payment_check_on: true,
      ...overrides,
    },
  });
const cancelled = (overrides: Partial<CancelledUnanswered> = {}) =>
  order({
    status: "cancelled",
    cancelled_unanswered: { at: ASKED, nothing_taken_at: null, watching: true, needs_person: false, reason: null, ...overrides },
  });
const textOf = (element: React.ReactElement) => {
  const { container, unmount } = render(element);
  const text = container.textContent;
  unmount();
  return text;
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a payment only a person can settle", () => {
  const o = unanswered({ needs_person: true, reason: REASON });

  it("is never called unanswered, nor promised to be recorded", () => {
    const notice = textOf(<PaymentNotice o={o} />);
    expect(notice).toContain("Payment to settle: Square has a payment for this order");
    expect(notice).toContain(`Last payment check: ${REASON}.`);
    expect(notice).toContain("Cancel order then frees the items here; it refunds nothing.");
    expect(notice).not.toMatch(/has not said|records it on its own/);
    const dialog = textOf(<UnansweredCancelWords o={o} />);
    expect(dialog).toContain(REASON);
    expect(dialog).toContain("It refunds nothing");
    expect(dialog).not.toMatch(/never answered|still arrives/);
  });

  it("is marked so in the list, before and after a cancel", () => {
    const after = cancelled({ needs_person: true, reason: REASON });
    for (const each of [o, after]) {
      expect(textOf(<PaymentMark o={each} />)).toBe("PAYMENT TO SETTLE");
      expect(textOf(<PaymentMark o={each} short />)).toBe("TO SETTLE");
    }
    expect(cancelledUnpaidWords(after)).toContain(`(${REASON}). Settle it in Square`);
  });
});

describe("where the drawer has no Cancel order button", () => {
  it.each([
    ["unanswered", {}],
    ["in progress at the provider", { in_progress: true, reason: "the Square payment is still in progress" }],
    ["with the payment check off", { payment_check_on: false }],
    ["to settle", { needs_person: true, reason: REASON }],
  ])("the notice never mentions it (%s)", (_name, facts) => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    const text = textOf(<PaymentNotice o={unanswered(facts)} />);
    expect(text).toContain("What to do:");
    expect(text).not.toMatch(/cancel/i);
  });

  it("promises what the payment check does only while the check is on", () => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    expect(textOf(<PaymentNotice o={unanswered()} />)).toContain("the payment check lets the order go once Square says so");
    const off = textOf(<PaymentNotice o={unanswered({ payment_check_on: false })} />);
    expect(off).toContain("Then switch the payment check back on");
    expect(off).not.toContain("within minutes");
  });
});

describe("an order staff cancelled while its payment was unanswered", () => {
  it("is no longer unknown once the provider has said it took nothing", () => {
    const o = cancelled({ nothing_taken_at: ASKED, watching: false });
    expect(textOf(<PaymentMark o={o} />)).toBe("");
    expect(cancelledUnpaidWords(o)).toBe(" while its payment was unanswered · Square has said since that nothing was charged");
  });

  it("promises to record a late payment only while the shop still asks", () => {
    expect(textOf(<PaymentMark o={cancelled()} />)).toBe("PAYMENT UNKNOWN");
    expect(cancelledUnpaidWords(cancelled())).toContain("A payment that still arrives is recorded here");
    const over = cancelled({ watching: false });
    expect(textOf(<PaymentMark o={over} />)).toBe("PAYMENT UNKNOWN");
    expect(cancelledUnpaidWords(over)).toContain("the shop no longer asks. Look the order up in Square");
    expect(cancelledUnpaidWords(over)).not.toContain("recorded here");
  });
});

describe("putting a refunded order's items back on sale", () => {
  const box = (o: StagedOrder, button: string) => {
    render(<OrderMoneyActions order={o} isOwner disabled={false} flash={vi.fn()} update={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: button }));
    return screen.getByRole<HTMLInputElement>("checkbox", { name: /Put the items back on sale/ });
  };

  it.each(["Refund", "Cancel order"])("%s: ticked for an ordinary paid order, not when its stock was short", (button) => {
    const paid = order({ status: "paid", stage: "to_ship", actions: ["refund", "cancel"] });
    expect(box({ ...paid, stock_short: false }, button).checked).toBe(true);
    cleanup();
    expect(box({ ...paid, stock_short: true }, button).checked).toBe(false);
    expect(screen.getByText(/tick only if you still have them/)).toBeTruthy();
  });
});

describe("where a refunded order's units went", () => {
  const FLASH = { status: "refunded", customerEmailed: true };
  const SQUARE = "Service unavailable";
  /** What staff read after pressing `button` and confirming, when the shop answers `answer`. */
  const saidAfter = async (button: "Refund" | "Cancel order" | "Put items back on sale", answer: object) => {
    vi.spyOn(http, "api").mockResolvedValue({ ...FLASH, ...answer });
    const flash = vi.fn();
    const refunded = button === "Put items back on sale";
    const o = order(refunded ? { status: "refunded", actions: ["restock"] } : { status: "paid", actions: ["refund", "cancel"] });
    render(<OrderMoneyActions order={o} isOwner disabled={false} flash={flash} update={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: button }));
    fireEvent.click(screen.getByRole("button", { name: refunded ? "Put back on sale" : /\$60\.00/ }));
    await waitFor(() => expect(flash).toHaveBeenCalledOnce());
    return flash.mock.calls[0][0] as string;
  };
  const went = (quantity: number, onSale: number) => ({ unitsWent: { toOrders: [{ orderId: 151, quantity }], onSale } });

  it.each([
    ["Refund", "Refund issued via Square"],
    ["Cancel order", "Order #149 cancelled and refunded"],
  ] as const)("%s names the waiting order, and says on sale only of units that are", async (button, what) => {
    expect(await saidAfter(button, { restocked: true, ...went(1, 0) })).toBe(
      `${what} · 1 unit went to order #151, which was waiting for it · customer emailed`,
    );
    cleanup();
    expect(await saidAfter(button, { restocked: true, ...went(2, 1) })).toBe(
      `${what} · 2 units went to order #151, which was waiting for them · 1 unit back on sale · customer emailed`,
    );
  });

  it("names every order that got some", async () => {
    const toOrders = [
      { orderId: 151, quantity: 1 },
      { orderId: 152, quantity: 2 },
    ];
    expect(await saidAfter("Refund", { restocked: true, unitsWent: { toOrders, onSale: 0 } })).toContain(
      "1 unit went to order #151, which was waiting for it · 2 units went to order #152, which was waiting for them · customer",
    );
  });

  it("says so after Put items back on sale too", async () => {
    const button = "Put items back on sale";
    expect(await saidAfter(button, { restocked: true, ...went(1, 0) })).toBe(
      "Order #149: 1 unit went to order #151, which was waiting for it",
    );
    cleanup();
    expect(await saidAfter(button, { restocked: true, ...went(1, 2) })).toBe(
      "Order #149: 1 unit went to order #151, which was waiting for it · 2 units back on sale",
    );
  });

  it("does not call our own stock back when Square refused its half", async () => {
    const answer = { restocked: false, restockError: SQUARE, ...went(1, 0) };
    expect(await saidAfter("Refund", answer)).toBe(
      `Refund issued via Square · 1 unit went to order #151, which was waiting for it · Square's count is NOT back (${SQUARE}); press "Put items back on sale" to try again · customer emailed`,
    );
    cleanup();
    expect(await saidAfter("Put items back on sale", answer)).toBe(
      `Order #149: 1 unit went to order #151, which was waiting for it · Square's count is NOT back (${SQUARE}). Try again later.`,
    );
  });

  it("reads as before for an ordinary restock, and from an API that does not say", async () => {
    expect(await saidAfter("Refund", { restocked: true })).toBe("Refund issued via Square · items back on sale · customer emailed");
    cleanup();
    expect(await saidAfter("Refund", { restocked: false })).toBe("Refund issued via Square · customer emailed");
    cleanup();
    expect(await saidAfter("Refund", { restocked: false, restockError: SQUARE })).toContain(
      `our own stock is back, Square's count is NOT (${SQUARE}); press`,
    );
    cleanup();
    expect(await saidAfter("Put items back on sale", { restocked: true })).toBe("Order #149's items are back on sale");
    cleanup();
    expect(await saidAfter("Put items back on sale", { restocked: false, restockError: SQUARE })).toBe(
      `Our own stock is back; Square's count is NOT (${SQUARE}). Try again later.`,
    );
  });
});
