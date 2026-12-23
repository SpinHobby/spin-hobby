// The account page's orders (GET /orders and /orders/:id) as the shopper sees them: their status in the Order status page's words,
// a part refund and where they go.
import { statusWords, type StatusWords } from "../support/orderWords";
import type { Address, Order } from "../types";

/** What went back on an order that goes on, or 0: a full refund is in the order's status already. */
export function partRefundCents(o: Pick<Order, "refunded_cents" | "total_cents">) {
  const refunded = o.refunded_cents ?? 0;
  return refunded < o.total_cents ? refunded : 0;
}

/** The order's status, worded as on the Order status page. */
export function orderWords(o: Order): StatusWords {
  return statusWords({
    status: o.status,
    stage: o.stage,
    delivery: o.delivery_method ?? undefined,
    refundedCents: o.refunded_cents ?? 0,
    totalCents: o.total_cents,
    afterCancel: o.after_cancel,
  });
}

/** A shipping address as one line ("200 Bay St, Toronto, ON, M5J 2J2, CA"), or "—" without one. */
export function addressLine(a?: Address | null) {
  if (!a) return "—";
  return [
    a.address1 ?? a.address?.primary,
    a.address2 ?? a.address?.secondary,
    [a.city, a.province].filter(Boolean).join(", "),
    a.postalCode,
    a.country,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Who collects a pickup order, or null when the order doesn't say. */
export const collectorName = (a?: Address | null) => [a?.firstName, a?.lastName].filter(Boolean).join(" ") || null;
