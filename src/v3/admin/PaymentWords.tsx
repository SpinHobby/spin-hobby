// The admin's words for an order's money beyond its stage (the rules are in orderPayment.ts): the list's mark, the drawer's notice and the
// Cancel dialog's words for a checkout whose payment was never answered.
import { Banner, StatusBadge } from "../../components";
import type { Order } from "../types";
import type { StagedOrder } from "./orderStage";
import { paidAfterCancelOf, providerName, unansweredOf } from "./orderPayment";
import { shopClockTime, shopWhen } from "./shopTime";

/** The list's mark beside the stage badge, or null for an ordinary order. */
export function PaymentMark({ o }: { o: Order }) {
  const late = paidAfterCancelOf(o);
  if (late?.open) return <StatusBadge tone="bad">PAID AFTER CANCEL</StatusBadge>;
  if (unansweredOf(o)) return <StatusBadge tone="warn">PAYMENT UNANSWERED</StatusBadge>;
  if (o.status === "cancelled" && (o as StagedOrder).cancelled_unanswered) return <StatusBadge tone="neutral">PAYMENT UNKNOWN</StatusBadge>;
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
  const canCancelLater = Date.parse(unanswered.cancel_from) > Date.now();
  return (
    <Banner tone="info">
      <b>Payment unanswered</b> since {shopWhen(unanswered.since)}. {provider} has not said whether this order was paid, so its items stay
      held and off sale.{" "}
      {unanswered.in_progress
        ? `The last payment check says ${provider} still has the payment in progress: it may still go through, so Cancel order waits. Let it finish, or void it in ${provider}.`
        : unanswered.reason
          ? `Last payment check${unanswered.last_checked_at ? ` (${shopClockTime(unanswered.last_checked_at)})` : ""}: ${unanswered.reason}.`
          : unanswered.payment_check_on
            ? `The payment check has not asked ${provider} yet.`
            : ""}
      {!unanswered.payment_check_on &&
        ` The shop's payment check is switched off (PAYMENT_RECOVERY_INTERVAL_MINUTES is 0), so nobody is asking ${provider} and Cancel order can't see a payment still in progress there.`}{" "}
      <b>What to do:</b> look the order up in {provider} first. If the money arrived, don't cancel: the shop records it on its own within
      minutes. If nothing arrived, Cancel order frees the items
      {canCancelLater ? ` (from ${shopClockTime(unanswered.cancel_from)}, 15 minutes after the latest attempt)` : ""}. A payment that still
      arrives after a cancel is recorded on this order and the shop is emailed.
    </Banner>
  );
}

/** The Cancel dialog's words for an unpaid checkout whose charge may have moved money (chargeMayHaveMoved). */
export function UnansweredCancelWords({ o }: { o: Order }) {
  const provider = providerName(o);
  return (
    <>
      <p>
        {provider} never answered this order's payment, so nobody knows yet whether the buyer was charged. Look the order up in {provider}{" "}
        first: if the money arrived, don't cancel (the shop records it on its own).
      </p>
      <p>
        If nothing arrived, cancelling frees its items for other shoppers straight away. If a payment still arrives later, it is recorded on
        this order and the owner and staff are emailed to refund it or ship it. The buyer is not emailed.
      </p>
    </>
  );
}
