// What staff are told about an order's money beyond its stage: a payment the provider never answered, an order cancelled while it was
// unanswered, and a payment that arrived after a cancel (spin-hobby-server src/modules/admin/orders/payment-facts.ts). The server
// decides each one from its single rule for an unsure charge; the website only puts it into words. An older server sends none of
// these fields: the list and drawer then look as before, and the Cancel dialog falls back on whether a charge was asked for.
import type { Order } from "../types";
import type { StagedOrder } from "./orderStage";

export const providerName = (o: Order) => (o.provider === "paypal" ? "PayPal" : "Square");

/** The order's payment check said no definite answer: still held, and nobody knows yet whether the buyer was charged. */
export const unansweredOf = (o: Order) => (o as StagedOrder).payment_unanswered ?? null;
/** A payment arrived after the order was cancelled. */
export const paidAfterCancelOf = (o: Order) => (o as StagedOrder).paid_after_cancel ?? null;

/**
 * Whether Cancel order on this unpaid checkout must not say "never paid": the server says its payment is unanswered, or (an older
 * server, without that answer) a charge was asked for.
 */
export function chargeMayHaveMoved(o: Order) {
  const s = o as StagedOrder;
  if (s.payment_unanswered !== undefined) return !!s.payment_unanswered;
  const meta = (o as { provider_metadata?: { capture_started_at?: unknown } | null }).provider_metadata;
  return o.status === "pending" && !!meta?.capture_started_at;
}

/** The drawer's line under a cancelled order that was let go before any payment was recorded. */
export function cancelledUnpaidWords(o: Order) {
  return (o as StagedOrder).cancelled_unanswered
    ? " while its payment was unanswered · whether money moved was not known. A payment that still arrives is recorded here and the shop is emailed"
    : // a checkout let go before it was paid: no money was taken, so none went back
      " before payment · nothing was charged";
}
