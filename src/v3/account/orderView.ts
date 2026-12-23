// The account page's orders (GET /orders and /orders/:id) as the shopper sees them: which ones show, their status in the Order status
// page's words, what was refunded and where they go.
import { statusWords, type StatusWords } from "../support/orderWords";
import type { Address, Order, OrderEvent } from "../types";

/**
 * Whether the order got past checkout. A checkout that was never paid (still open, or let go when the shopper tried again) is
 * not an order to the shopper. Any other status means the shop has been paid, so it shows even without a payment time.
 */
export const wasPaid = (o: Pick<Order, "status" | "paid_at">) => !!o.paid_at || (o.status !== "pending" && o.status !== "cancelled");

/** What the shopper got back so far: the amounts on the order's "refunded" steps. */
export const refundedCents = (events: OrderEvent[]) =>
  events.filter((e) => e.event_type === "refunded").reduce((sum, e) => sum + Number(e.data?.amount_cents ?? 0), 0);

/**
 * The order's status, worded as on the Order status page. GET /orders sends no stage and no history, so a row there goes by its
 * status alone; the open order (GET /orders/:id) has both.
 */
export function orderWords(o: Order & { order_events?: OrderEvent[] }): StatusWords {
  return statusWords({
    status: o.status,
    stage: o.stage,
    delivery: o.delivery_method ?? undefined,
    refundedCents: refundedCents(o.order_events ?? []),
    totalCents: o.total_cents,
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
