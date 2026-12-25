// The admin's words for an order's money beyond its stage (the rules are in orderPayment.ts): the list's mark, the drawer's notice and the
// Cancel dialog's words for a checkout whose payment was never answered.
import { Banner, StatusBadge } from "../../components";
import { isOn } from "../../features";
import type { Order } from "../types";
import type { StagedOrder } from "./orderStage";
import { answeringNow, cancelledUnansweredOf, needsPerson, paidAfterCancelOf, providerName, unansweredOf } from "./orderPayment";
import { shopClockTime, shopWhen } from "./shopTime";

/**
 * The list's mark beside the stage badge, or null for an ordinary order. `short` is the phone's copy under the order number (the
 * Status column is off screen there): fewer words, same tones.
 */
export function PaymentMark({ o, short = false }: { o: Order; short?: boolean }) {
  const late = paidAfterCancelOf(o);
  const unanswered = unansweredOf(o);
  if (late?.open) return <StatusBadge tone="bad">{short ? "PAID LATE" : "PAID AFTER CANCEL"}</StatusBadge>;
  if (needsPerson(o)) return <StatusBadge tone="warn">{short ? "TO SETTLE" : "PAYMENT TO SETTLE"}</StatusBadge>;
  if (unanswered && answeringNow(unanswered)) return <StatusBadge tone="neutral">{short ? "PAYING" : "PAYMENT IN PROGRESS"}</StatusBadge>;
  if (unanswered) return <StatusBadge tone="warn">{short ? "UNANSWERED" : "PAYMENT UNANSWERED"}</StatusBadge>;
  const cancelled = cancelledUnansweredOf(o);
  if (cancelled && !cancelled.nothing_taken_at) return <StatusBadge tone="neutral">{short ? "UNKNOWN" : "PAYMENT UNKNOWN"}</StatusBadge>;
  return null;
}

/** The drawer's notice: what is known of the payment and what to do, in plain words. Nothing for an ordinary order. */
export function PaymentNotice({ o }: { o: Order }) {
  const unanswered = unansweredOf(o);
  const late = paidAfterCancelOf(o);
  const provider = providerName(o);
  if (late?.open) {
    const how =
      late.cancelled_by === "staff"
        ? (o as StagedOrder).cancelled_unanswered
          ? "by staff while its payment was unanswered"
          : "by staff"
        : late.cancelled_by === "hold"
          ? "when its checkout ran out of time"
          : "before this payment arrived";
    return (
      <Banner tone="error">
        <b>Paid after it was cancelled</b> ({shopWhen(late.at)}). This order had been cancelled {how}, so its items were back on sale in
        between.
        {late.stock_short && " The stock check says some of its units may already be gone."}
        {late.also_paid.length > 0 &&
          ` The same buyer also paid ${late.also_paid.map((id) => `order #${id}`).join(", ")} for these items: they may have paid twice.`}{" "}
        Decide now: if the units are still here, ship it as usual; if not, refund it. The buyer's receipt says we are checking and will
        email either tracking or a refund.
      </Banner>
    );
  }
  if (!unanswered) return null;
  // the drawer draws Cancel order for an unpaid order only with this flag on (OrderDrawer in Screens.tsx)
  const canCancel = isOn("orderRefundTools");
  if (unanswered.needs_person)
    return (
      <Banner tone="error">
        <b>Payment to settle</b>: {provider} has a payment for this order, but the shop does not record it by itself. Last payment check:{" "}
        {unanswered.reason}. Its items stay held and off sale. <b>What to do:</b> look the order up in {provider}, then refund what is left
        of the payment there or agree with the buyer to ship the order by hand.
        {canCancel && " Cancel order then frees the items here; it refunds nothing."}
      </Banner>
    );
  if (answeringNow(unanswered))
    return (
      <Banner tone="info">
        <b>Payment in progress</b>: its charge was asked of {provider} at {shopClockTime(unanswered.latest_attempt_at)}, and {provider}{" "}
        usually answers within seconds. Its items are held meanwhile. If no answer comes in the next couple of minutes, this order is marked
        Payment unanswered, with what to do.
      </Banner>
    );
  const canCancelLater = Date.parse(unanswered.cancel_from) > Date.now();
  // the in-progress answer is the provider's last real one; a later check that could not reach it says so after it
  const laterCheck =
    unanswered.in_progress && unanswered.reason && !/still in progress/.test(unanswered.reason)
      ? ` Latest payment check${unanswered.last_checked_at ? ` (${shopClockTime(unanswered.last_checked_at)})` : ""}: ${unanswered.reason}, so that in-progress answer is the last one ${provider} gave.`
      : "";
  return (
    <Banner tone="info">
      <b>Payment unanswered</b> since {shopWhen(unanswered.since)}. {provider} has not said whether this order was paid, so its items stay
      held and off sale.{" "}
      {unanswered.in_progress
        ? `The payment check says ${provider} still has the payment in progress: it may still go through${canCancel ? ", so Cancel order waits" : ""}. Let it finish, or void it in ${provider}.${laterCheck}`
        : unanswered.reason
          ? `Last payment check${unanswered.last_checked_at ? ` (${shopClockTime(unanswered.last_checked_at)})` : ""}: ${unanswered.reason}.`
          : unanswered.payment_check_on
            ? `The payment check has not asked ${provider} yet.`
            : ""}
      {!unanswered.payment_check_on &&
        ` The shop's payment check is switched off (PAYMENT_RECOVERY_INTERVAL_MINUTES is 0), so nobody is asking ${provider}${canCancel ? " and Cancel order can't see a payment still in progress there" : ""}.`}{" "}
      <b>What to do:</b> look the order up in {provider} first.{" "}
      {canCancel ? (
        <>
          If the money arrived, don't cancel: the shop records it on its own within minutes. If nothing arrived, Cancel order frees the
          items
          {canCancelLater ? ` (from ${shopClockTime(unanswered.cancel_from)}, 15 minutes after the latest attempt)` : ""}. A payment that
          still arrives after a cancel is recorded on this order and the shop is emailed.
        </>
      ) : unanswered.payment_check_on ? (
        `If the money arrived, the shop records it on its own within minutes. If nothing arrived, the payment check lets the order go once ${provider} says so, and its items go back on sale.`
      ) : (
        "Then switch the payment check back on: it records the payment if the money arrived, or lets the order go and puts its items back on sale if nothing did."
      )}
    </Banner>
  );
}

/** The Cancel dialog's words for an unpaid checkout whose charge may have moved money (chargeMayHaveMoved). */
export function UnansweredCancelWords({ o }: { o: Order }) {
  const provider = providerName(o);
  if (needsPerson(o))
    return (
      <>
        <p>
          {provider} has a payment for this order that the shop does not record by itself: {unansweredOf(o)?.reason}. Settle it in{" "}
          {provider} first.
        </p>
        <p>
          Cancelling frees its items for other shoppers straight away. It refunds nothing, records nothing and does not email the buyer.
        </p>
      </>
    );
  return (
    <>
      <p>
        {provider} never answered this order's payment, so nobody knows yet whether the buyer was charged. Look the order up in {provider}{" "}
        first: if the money arrived, don't cancel (the shop records it on its own).
      </p>
      <p>
        If nothing arrived, cancelling frees its items for other shoppers straight away. Cancelling does not email the buyer. If a payment
        still arrives later, it is recorded on this order, the buyer gets a receipt saying we are checking the items, and the owner and
        staff are emailed to refund it or ship it.
      </p>
    </>
  );
}
