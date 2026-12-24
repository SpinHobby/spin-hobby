// What staff are told about an order's money beyond its stage: a payment the provider never answered, an order cancelled while it was
// unanswered, and a payment that arrived after a cancel (spin-hobby-server src/modules/admin/orders/payment-facts.ts). The server
// decides each one from its single rule for an unsure charge; the website only puts it into words. An older server sends none of
// these fields: the list and drawer then look as before, and the Cancel dialog falls back on whether a charge was asked for.
import type { Order } from "../types";
import type { StagedOrder } from "./orderStage";

export const providerName = (o: Order) => (o.provider === "paypal" ? "PayPal" : "Square");

/** The order's payment check said no definite answer: still held, and nobody knows yet whether the buyer was charged. */
export const unansweredOf = (o: Order) => (o as StagedOrder).payment_unanswered ?? null;
/**
 * The server counts a charge as unanswered from its first second (its single rule). For the first ANSWERING_MS after the latest
 * attempt the admin says "Payment in progress" instead, since an ordinary card payment is answered within seconds.
 */
export const ANSWERING_MS = 2 * 60_000;
export const answeringNow = (u: { latest_attempt_at: string; in_progress: boolean }, now = Date.now()) =>
  !u.in_progress && now - Date.parse(u.latest_attempt_at) < ANSWERING_MS;
/** Staff cancelled it while its payment was unanswered, and it was not paid since. */
export const cancelledUnansweredOf = (o: Order) => (o.status === "cancelled" ? ((o as StagedOrder).cancelled_unanswered ?? null) : null);
/** The provider holds a payment for this unpaid order that the shop never records by itself: a person settles it there. */
export const needsPerson = (o: Order) => !!(unansweredOf(o) ?? cancelledUnansweredOf(o))?.needs_person;
/** Some of its units may have been gone already when it was paid, so a refund should not put them on sale unless staff have them. */
export const stockWasShort = (o: Order) => !!(o as StagedOrder).stock_short;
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
  const unanswered = cancelledUnansweredOf(o);
  // a checkout let go before it was paid: no money was taken, so none went back
  if (!unanswered) return " before payment · nothing was charged";
  const provider = providerName(o);
  const was = " while its payment was unanswered · ";
  if (unanswered.nothing_taken_at) return `${was}${provider} has said since that nothing was charged`;
  if (unanswered.needs_person)
    return `${was}${provider} has a payment for it that the shop does not record by itself (${unanswered.reason}). Settle it in ${provider}`;
  // an older server does not say whether it is still watched
  if (unanswered.watching === false)
    return `${was}${provider} never said whether money moved, and the shop no longer asks. Look the order up in ${provider}`;
  return `${was}whether money moved was not known. A payment that still arrives is recorded here and the shop is emailed`;
}
