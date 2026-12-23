import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaidAfterCancel, PaymentUnanswered, StagedOrder } from "./orderStage";
import { PaymentMark, PaymentNotice, UnansweredCancelWords } from "./PaymentWords";
import { shopClockTime, shopWhen } from "./shopTime";

const ASKED = "2026-12-20T18:00:00.000Z";
const CHECKED = "2026-12-20T18:05:00.000Z";
const CANCEL_FROM = "2026-12-20T18:15:00.000Z";
const ARRIVED = "2026-12-20T19:00:00.000Z";

function order(overrides: Partial<StagedOrder> = {}): StagedOrder {
  return {
    id: 149,
    status: "pending",
    provider: "square",
    subtotal_cents: 5000,
    shipping_cents: 899,
    tax_cents: 295,
    total_cents: 6194,
    shipping_method: "standard",
    tracking_number: null,
    carrier: null,
    shipped_at: null,
    billing_email: "buyer@example.com",
    created_at: ASKED,
    ...overrides,
  };
}

const unanswered = (overrides: Partial<PaymentUnanswered> = {}): StagedOrder =>
  order({
    payment_unanswered: {
      since: ASKED,
      latest_attempt_at: ASKED,
      cancel_from: CANCEL_FROM,
      provider: "square",
      in_progress: false,
      reason: null,
      last_checked_at: null,
      alerted: false,
      payment_check_on: true,
      ...overrides,
    },
  });

const paidLate = (late: Partial<PaidAfterCancel> = {}, overrides: Partial<StagedOrder> = {}): StagedOrder =>
  order({
    status: "paid",
    paid_after_cancel: { at: ARRIVED, cancelled_by: "staff", stock_short: false, also_paid: [], open: true, ...late },
    ...overrides,
  });

const lostTrack = { cancelled_unanswered: { at: CANCEL_FROM } };

const now = (iso: string) => vi.setSystemTime(new Date(iso));

beforeEach(() => {
  vi.useFakeTimers();
  now("2026-12-20T18:10:00.000Z"); // past the first two minutes, before staff may cancel
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("PaymentMark", () => {
  const mark = (o: StagedOrder, short = false) => {
    const { container, unmount } = render(<PaymentMark o={o} short={short} />);
    const text = container.textContent;
    unmount();
    return text;
  };

  it("marks nothing on an ordinary order, nor on one from an older server", () => {
    expect(mark(order())).toBe("");
    expect(mark(order({ payment_unanswered: null, cancelled_unanswered: null, paid_after_cancel: null }))).toBe("");
    expect(mark(order({ status: "cancelled" }))).toBe("");
  });

  it("says in progress for the first two minutes, then unanswered", () => {
    now("2026-12-20T18:01:59.000Z");
    expect(mark(unanswered())).toBe("PAYMENT IN PROGRESS");
    expect(mark(unanswered(), true)).toBe("PAYING");
    now("2026-12-20T18:02:00.000Z");
    expect(mark(unanswered())).toBe("PAYMENT UNANSWERED");
    expect(mark(unanswered(), true)).toBe("UNANSWERED");
  });

  it("marks an order cancelled while its payment was unanswered, and only while it is cancelled", () => {
    expect(mark(order({ status: "cancelled", ...lostTrack }))).toBe("PAYMENT UNKNOWN");
    expect(mark(order({ status: "cancelled", ...lostTrack }), true)).toBe("UNKNOWN");
    expect(mark(order({ status: "paid", ...lostTrack }))).toBe("");
  });

  it("marks a payment that arrived after a cancel, ahead of anything else, until staff have dealt with it", () => {
    expect(mark(paidLate())).toBe("PAID AFTER CANCEL");
    expect(mark(paidLate({}, { status: "cancelled", ...lostTrack }), true)).toBe("PAID LATE");
    expect(mark(paidLate({ open: false }))).toBe("");
  });
});

describe("PaymentNotice", () => {
  const notice = (o: StagedOrder) => {
    const { container, unmount } = render(<PaymentNotice o={o} />);
    const text = container.textContent;
    unmount();
    return text;
  };

  it("says nothing for an ordinary order, nor for a late payment staff have dealt with", () => {
    expect(notice(order())).toBe("");
    expect(notice(paidLate({ open: false }))).toBe("");
  });

  it("is an alert for a payment that arrived after a cancel, with when it came and what to decide", () => {
    render(<PaymentNotice o={paidLate()} />);
    const text = screen.getByRole("alert").textContent;
    expect(text).toContain(`Paid after it was cancelled (${shopWhen(ARRIVED)})`);
    expect(text).toContain("ship it as usual; if not, refund it");
    expect(text).not.toContain("may already be gone");
    expect(text).not.toContain("paid twice");
  });

  it("says how the order had been cancelled", () => {
    expect(notice(paidLate())).toContain("had been cancelled by staff, so");
    expect(notice(paidLate({}, lostTrack))).toContain("had been cancelled by staff while its payment was unanswered, so");
    expect(notice(paidLate({ cancelled_by: "hold" }))).toContain("had been cancelled when its checkout ran out of time, so");
    expect(notice(paidLate({ cancelled_by: "other" }))).toContain("had been cancelled before this payment arrived, so");
  });

  it("warns of units that may be gone and of the buyer's other paid orders for the same items", () => {
    const text = notice(paidLate({ stock_short: true, also_paid: [150, 151] }));
    expect(text).toContain("some of its units may already be gone");
    expect(text).toContain("also paid order #150, order #151 for these items: they may have paid twice");
  });

  it("asks nothing of staff in the first two minutes", () => {
    now("2026-12-20T18:00:30.000Z");
    const text = notice(unanswered());
    expect(text).toContain(`Payment in progress: its charge was asked of Square at ${shopClockTime(ASKED)}`);
    expect(text).not.toContain("What to do:");
  });

  it("names the provider, says since when, and what to do, once the payment is unanswered", () => {
    const text = notice({ ...unanswered(), provider: "paypal" });
    expect(text).toContain(`Payment unanswered since ${shopWhen(ASKED)}. PayPal has not said`);
    expect(text).toContain("The payment check has not asked PayPal yet.");
    expect(text).toContain("look the order up in PayPal first");
    expect(text).not.toContain("Square");
  });

  it("says from when staff may cancel, only until that time has come", () => {
    const from = `(from ${shopClockTime(CANCEL_FROM)}, 15 minutes after the latest attempt)`;
    expect(notice(unanswered())).toContain(from);
    now(CANCEL_FROM);
    expect(notice(unanswered())).toContain("Cancel order frees the items.");
  });

  it("gives the last check's reason, with its time when known", () => {
    const reason = "Square could not be reached";
    expect(notice(unanswered({ reason, last_checked_at: CHECKED }))).toContain(
      `Last payment check (${shopClockTime(CHECKED)}): ${reason}.`,
    );
    expect(notice(unanswered({ reason }))).toContain(`Last payment check: ${reason}.`);
  });

  it("says Cancel order waits while the provider has the payment in progress", () => {
    const text = notice(unanswered({ in_progress: true, reason: "Square says it is still in progress", last_checked_at: CHECKED }));
    expect(text).toContain("The payment check says Square still has the payment in progress");
    expect(text).toContain("so Cancel order waits");
    expect(text).not.toContain("Latest payment check");
  });

  it("adds a later check that got no answer to the provider's last in-progress one", () => {
    const text = notice(unanswered({ in_progress: true, reason: "Square could not be reached", last_checked_at: CHECKED }));
    expect(text).toContain(
      `Latest payment check (${shopClockTime(CHECKED)}): Square could not be reached, so that in-progress answer is the last one Square gave.`,
    );
  });

  it("says so when the shop's payment check is switched off, and doesn't promise that it will ask", () => {
    const text = notice(unanswered({ payment_check_on: false }));
    expect(text).toContain("payment check is switched off");
    expect(text).not.toContain("has not asked Square yet");
  });
});

describe("UnansweredCancelWords", () => {
  it("sends staff to the order's own provider first and never says the buyer was not charged", () => {
    const { container } = render(<UnansweredCancelWords o={order({ provider: "paypal" })} />);
    expect(container.textContent).toContain("PayPal never answered this order's payment");
    expect(container.textContent).toContain("Look the order up in PayPal first");
    expect(container.textContent).toContain("Cancelling does not email the buyer.");
    expect(container.textContent).not.toMatch(/never paid|nothing was charged|Square/);
  });
});
