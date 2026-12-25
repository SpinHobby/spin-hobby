import { describe, expect, it } from "vitest";
import {
  ANSWERING_MS,
  answeringNow,
  cancelledUnpaidWords,
  chargeMayHaveMoved,
  paidAfterCancelOf,
  providerName,
  REFUND_OPEN_MS,
  refundErrorToast,
  unansweredOf,
} from "./orderPayment";
import type { PaidAfterCancel, PaymentUnanswered, StagedOrder } from "./orderStage";

type AdminOrder = StagedOrder & { provider_metadata?: { capture_started_at?: string } | null };

function order(overrides: Partial<AdminOrder> = {}): AdminOrder {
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
    created_at: "2026-12-20T18:00:00.000Z",
    ...overrides,
  };
}

const unanswered: PaymentUnanswered = {
  since: "2026-12-20T18:00:00.000Z",
  latest_attempt_at: "2026-12-20T18:00:00.000Z",
  cancel_from: "2026-12-20T18:15:00.000Z",
  provider: "square",
  in_progress: false,
  reason: null,
  last_checked_at: null,
  alerted: false,
  payment_check_on: true,
};

const paidLate: PaidAfterCancel = {
  at: "2026-12-20T19:00:00.000Z",
  cancelled_by: "staff",
  stock_short: false,
  also_paid: [],
  open: true,
};

describe("providerName", () => {
  it("names PayPal for a PayPal order and Square for any other", () => {
    expect(providerName(order({ provider: "paypal" }))).toBe("PayPal");
    expect(providerName(order({ provider: "square" }))).toBe("Square");
    expect(providerName(order({ provider: undefined }))).toBe("Square");
  });
});

describe("unansweredOf and paidAfterCancelOf", () => {
  it("give the server's answer as it is", () => {
    expect(unansweredOf(order({ payment_unanswered: unanswered }))).toBe(unanswered);
    expect(paidAfterCancelOf(order({ paid_after_cancel: paidLate }))).toBe(paidLate);
  });

  it("are null for an ordinary order and for an older server that sends neither field", () => {
    expect(unansweredOf(order({ payment_unanswered: null }))).toBeNull();
    expect(unansweredOf(order())).toBeNull();
    expect(paidAfterCancelOf(order({ paid_after_cancel: null }))).toBeNull();
    expect(paidAfterCancelOf(order())).toBeNull();
  });
});

describe("answeringNow", () => {
  const asked = Date.parse(unanswered.latest_attempt_at);

  it("holds until two minutes after the latest attempt, and not from then on", () => {
    expect(answeringNow(unanswered, asked)).toBe(true);
    expect(answeringNow(unanswered, asked + ANSWERING_MS - 1)).toBe(true);
    expect(answeringNow(unanswered, asked + ANSWERING_MS)).toBe(false);
  });

  it("counts from the latest attempt, not the first", () => {
    const retried = { ...unanswered, latest_attempt_at: "2026-12-20T18:30:00.000Z" };
    expect(answeringNow(retried, Date.parse("2026-12-20T18:31:00.000Z"))).toBe(true);
  });

  it("never holds once the provider itself said the payment is in progress", () => {
    expect(answeringNow({ ...unanswered, in_progress: true }, asked)).toBe(false);
  });
});

describe("chargeMayHaveMoved", () => {
  const asked = { capture_started_at: "2026-12-20T18:00:00.000Z" };

  it("follows the server's answer, even against the order's own record of a charge", () => {
    expect(chargeMayHaveMoved(order({ payment_unanswered: unanswered }))).toBe(true);
    expect(chargeMayHaveMoved(order({ payment_unanswered: null, provider_metadata: asked }))).toBe(false);
  });

  it("falls back, with an older server, on whether a charge was asked for on an unpaid checkout", () => {
    expect(chargeMayHaveMoved(order({ provider_metadata: asked }))).toBe(true);
    expect(chargeMayHaveMoved(order({ provider_metadata: {} }))).toBe(false);
    expect(chargeMayHaveMoved(order({ provider_metadata: null }))).toBe(false);
    expect(chargeMayHaveMoved(order())).toBe(false);
    expect(chargeMayHaveMoved(order({ status: "paid", provider_metadata: asked }))).toBe(false);
  });
});

describe("refundErrorToast", () => {
  /** An error as lib/api.ts throws it for the server's answer. */
  const refused = (code?: string) => Object.assign(new Error("What to do next."), { status: 409, payload: { code } });

  it.each(["REFUND_UNCONFIRMED", "REFUND_PENDING"])("stays long enough to read when the refund's end isn't known (%s)", (code) => {
    expect(refundErrorToast(refused(code))).toEqual({ text: "What to do next.", ms: REFUND_OPEN_MS });
  });

  it("is an ordinary message for any other error", () => {
    expect(refundErrorToast(refused("REFUND_FAILED"))).toBe("What to do next.");
    expect(refundErrorToast(refused())).toBe("What to do next.");
    expect(refundErrorToast(new Error("No connection"))).toBe("No connection");
    expect(refundErrorToast(null)).toBe("Something went wrong");
  });
});

describe("cancelledUnpaidWords", () => {
  it("says nothing was charged only when no payment was left unanswered", () => {
    expect(cancelledUnpaidWords(order({ status: "cancelled", cancelled_unanswered: null }))).toContain("nothing was charged");
    expect(cancelledUnpaidWords(order({ status: "cancelled" }))).toContain("nothing was charged");
  });

  it("says it was not known whether money moved when the payment was unanswered", () => {
    const words = cancelledUnpaidWords(order({ status: "cancelled", cancelled_unanswered: { at: "2026-12-20T18:20:00.000Z" } }));
    expect(words).toContain("whether money moved was not known");
    expect(words).not.toContain("nothing was charged");
  });
});
