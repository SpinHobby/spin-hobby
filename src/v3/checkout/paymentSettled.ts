/*
 * What checkout does when this browser's earlier payment had no certain answer (a card charge whose answer was lost, a 504
 * PAYMENT_UNCONFIRMED) and the shop's payment check then settles it. The server's POST /cart/quote says it, for a buyer who proves
 * the order is theirs (the tab's holdToken or their account): `paymentChecking` while it is still being checked, then `paymentSettled`
 * once it went through or didn't (the API's QuoteService.ownSettled). Kept free of imports so `npm run test:checkout` runs it as it is.
 */

/** POST /cart/quote's `paymentSettled`: how the buyer's own unsure payment for these items or this code ended. */
export interface SettledPayment {
  orderId: number;
  paid: boolean;
  status: string;
  items: { variationId: string; quantity: number }[];
  /**
   * Sent (true) only for a paid order whose money arrived after the order had been cancelled (the API's `paid_after_cancel`): its items
   * may be gone, so the shop checks them before it ships or refunds it. An older API never sends it.
   */
  afterCancel?: boolean;
}

/** The parts of a quote this reads. An API older than these fields sends none of them (undefined, never null). */
export interface PaymentNews {
  paymentChecking?: string | null;
  paymentSettled?: SettledPayment | null;
  /** How the payment of the order the quote named stands (./unsureNews.ts askAbout). Null: not proven ours, or the shop can't tell. */
  aboutOrder?: OwnPayment | null;
}

/** How the payment of one order named by the tab that waits on it stands (the API's QuoteService.ownPayment). */
export interface OwnPayment extends Omit<SettledPayment, "paid"> {
  /** `unpaid`: nothing was taken for it, and nothing can be any more. `checking`: a charge of it may still go through. */
  state: "paid" | "refunded" | "unpaid" | "checking";
}

/**
 * What this tab knows: whether it is waiting on an unsure payment of its own, and the order of that payment (when waiting) or of its
 * latest checkout. `covers`: the quote is for that payment's items or code, so it can say how it ended (true when left out); "code"
 * when it shares only the code, which the server answers for only when the code is limited in uses (ownHold.ts covers).
 */
export interface TabPayment {
  waiting: boolean;
  order: number | null;
  covers?: boolean | "code";
  /** Every order the tab waits on (null: one waited on with no order known), when it waits on more than `order`. */
  orders?: (number | null)[];
}

export type Outcome =
  /** It went through: show the order, as after a normal payment. */
  | { kind: "paid"; payment: SettledPayment }
  /** The provider took nothing: the buyer was not charged and can pay now. */
  | { kind: "unpaid" }
  /** The check ended without the server saying how (an API that has `paymentChecking` but not `paymentSettled`, or a checkout the
   * hold let go while its charge was still unsure): neither "it went through" nor "you weren't charged" can be said. */
  | { kind: "ended" }
  /** An API with neither field (the one before round E): nothing ever says the check ended, so the page keeps what it was told. */
  | { kind: "unknown" }
  /** A quote of other items, or of other items with only the code (a reusable one the server never answers for): it says nothing
   * of the waited-on payment, and the server's silence means this cart is not held up by it. The tab keeps waiting, with its proof,
   * but this cart's pay button follows the server's `paymentChecking` alone, as after a reload (the server still refuses a second
   * charge with 504 while its guard applies). */
  | { kind: "elsewhere" };

/**
 * What a fresh quote says about this tab's earlier payment, or null when there is nothing to say (still checking, or nothing of
 * this tab's); "elsewhere" when the tab waits and the quote is not about that payment. Only news of the tab's own order counts:
 * one it waits on, or its latest checkout (a payment whose answer never reached the tab at all). News of an order the tab waits on
 * is taken whatever the cart holds (the server sends it only for an order this quote is about): it is never "elsewhere". A tab
 * waiting with no order known (another device of the account) takes only "it went through", never another order's "didn't go
 * through". That it didn't go through is said only to a tab that waited on that order, since a tab whose card was simply declined
 * was told so already.
 */
export function outcomeOf(fresh: PaymentNews, tab: TabPayment): Outcome | null {
  if (fresh.paymentChecking) return null;
  const settled = fresh.paymentSettled;
  const waitedOn = tab.waiting ? (tab.orders ?? [tab.order]) : [];
  const waited = !!settled && waitedOn.includes(settled.orderId);
  const ours = !!settled && (waited || settled.orderId === tab.order || (settled.paid && waitedOn.includes(null)));
  if (!tab.waiting) return ours && settled?.paid ? { kind: "paid", payment: settled } : null;
  if (ours && settled?.paid) return { kind: "paid", payment: settled };
  if (waited) return { kind: "unpaid" };
  if (tab.covers === false) return { kind: "elsewhere" };
  if (settled === undefined && fresh.paymentChecking === undefined) return { kind: "unknown" };
  // only the code ties this quote to the payment: if it is a reusable one the server says nothing, even while it is still checked
  if (tab.covers === "code") return { kind: "elsewhere" };
  return { kind: "ended" };
}

/**
 * What checkout does with an outcome that is not "paid": its new `unsure`, its pay error (null: left as it is) and the note to say
 * once (empty: none), and whether the wait ends.
 */
export function afterOutcome(
  outcome: Exclude<Outcome, { kind: "paid" }>,
  unsure: string,
): { stopWaiting: boolean; unsure: string; payError: string | null; note: string } {
  // nothing said of the waited-on payment: the wait and its proof stay, and this cart is no longer held up by the 504's words
  // (a refusal of this cart's own payment, shown meanwhile, stays too)
  if (outcome.kind === "elsewhere") return { stopWaiting: false, unsure: "", payError: null, note: "" };
  return {
    stopWaiting: true,
    unsure: "",
    // an API that never says how it ended: what the payment's answer said stays, as it always did
    payError: outcome.kind === "unknown" ? unsure : "",
    note: outcome.kind === "unpaid" ? NOT_PAID : outcome.kind === "ended" ? CHECK_ENDED : "",
  };
}

/** The buyer's own earlier payment is still being checked: the server's quote says so, or a payment of this tab just answered 504. */
export function checkingNow(quote: PaymentNews | null | undefined, unsure: string): boolean {
  return !!quote?.paymentChecking || !!unsure;
}

/** The cart's quantities once a paid order took its items: what it bought comes off, whatever else is in the cart stays. */
export function afterPurchase<Line extends { variationId: string; quantity: number }>(
  lines: Line[],
  bought: { variationId: string; quantity: number }[],
): Line[] {
  const took = new Map<string, number>();
  for (const b of bought) took.set(b.variationId, (took.get(b.variationId) ?? 0) + b.quantity);
  return lines.map((l) => ({ ...l, quantity: Math.max(0, l.quantity - (took.get(l.variationId) ?? 0)) }));
}

/**
 * The late confirmation of an order paid after it had been cancelled promises no packing (checksItemsFirst): the receipt email says
 * the same. Followed on the page by who is emailed, and how it ends (eitherWay).
 */
export const PAID_AFTER_CANCEL =
  "Your payment reached us after this order had been cancelled, so we're checking that we still have everything for you.";

/**
 * How the shop's check ends, after "We'll email you either way: ", in the receipt email's words for an order that ships or is picked
 * up. Null while the page doesn't know which: neither is promised.
 */
export function eitherWay(delivery: "ship" | "pickup" | null): string {
  const kept =
    delivery === "pickup"
      ? "when it is ready to collect"
      : delivery === "ship"
        ? "your tracking once it ships"
        : "what happens next once we've checked";
  return `${kept}, or a full refund if something is no longer available.`;
}

/** The order went through only after it had been cancelled: its confirmation says PAID_AFTER_CANCEL, never "we're packing it up". */
export function checksItemsFirst(payment: Pick<SettledPayment, "afterCancel"> | null | undefined): boolean {
  return payment?.afterCancel === true;
}

/** Said once, when the earlier payment did not go through. */
export const NOT_PAID = "Your earlier payment didn't go through, so you haven't been charged. You can pay now.";
/** NOT_PAID while something else in the cart sold or changed: "Update my cart", above the Pay button, comes first. */
export const NOT_PAID_UPDATE_FIRST =
  "Your earlier payment didn't go through, so you haven't been charged. You can pay once you've updated your cart.";
/** NOT_PAID with nothing to pay (the empty cart), or while the cart couldn't be priced, which the page says itself. */
export const NOT_PAID_EMPTY = "Your earlier payment didn't go through, so you haven't been charged.";
/** NOT_PAID while the tab still waits on another payment, which may have gone through: only this one is called not charged. */
export const ONE_NOT_PAID = "One of your earlier payments didn't go through, so you haven't been charged for that one.";
/** Said beside a checkout of other items, when a payment asked for in another tab went through. A link to its order follows. */
export const PAID_BESIDE = "Your earlier payment went through.";
/** Said once, when the earlier payment went through and was given back in full: neither its confirmation nor "you haven't been charged". */
export const REFUNDED = "Your earlier payment went through and has since been refunded in full.";
/** Said once, when a check the tab can't follow by order or items ended and the server didn't say how (see Outcome "ended"). */
export const CHECK_ENDED =
  "We're no longer checking your earlier payment on this page. If it went through, your receipt will be in your email. Not sure? Write to us before you pay again:";
/** Added to the "still checking" message on the page that asks again by itself (every 30 seconds). */
export const UPDATES_ITSELF = "This page updates by itself.";
/** Shown, with Pay off, while a payment waited on holds an item of this cart and the server's quote hasn't said yet how it ended. */
export const CHECKING_HERE =
  "We're checking whether your earlier payment for an item in this cart went through. Please don't pay again yet.";
/** Shown, with Pay off, once a charge ended with no answer (the connection dropped, a server error), until the server has been asked. */
export const CHARGE_ANSWER_LOST =
  "We didn't get an answer about your payment, so we're checking whether it went through. Please don't pay again yet.";
/** Shown, with Pay off, once the server has had nothing to say for a while about a payment for an item of the cart. Our address follows. */
export const UNANSWERED_HERE =
  "We couldn't find out whether your earlier payment for an item in this cart went through. If it did, your receipt will be in your email. To pay for the rest of the cart now, remove that item. Not sure? Write to us before you pay for it again:";
/** After UNANSWERED_HERE, before the button that opens Pay again: nobody can promise the first payment didn't go through. */
export const PAY_AGAIN_RISK =
  "You can also choose to pay for it again now. If your earlier payment did go through, you will be charged twice.";
/** The empty cart's words while the tab waits on a payment, and once nobody knows how it ended (our address follows that one). */
export const CHECKING_EMPTY =
  "We're still checking whether your earlier payment went through. Please don't pay for the same items again yet.";
export const UNANSWERED_EMPTY =
  "We couldn't find out whether your earlier payment went through. If it did, your receipt will be in your email. Not sure? Write to us before you pay for the same items again:";
/** Shown, with Pay off for those items, to a buyer signed out (or whose session was lost) while their payment was being checked. */
export const SIGNED_OUT_WHILE_CHECKING =
  "You were signed out while we were checking your earlier payment for an item in this cart. Sign in again to see how it ended, and please don't pay again for it until then: if it went through, your receipt is in your email. To pay for the rest of the cart now, remove that item.";
/** The same on the empty cart. */
export const SIGNED_OUT_EMPTY =
  "You were signed out while we were checking your earlier payment. Sign in again to see how it ended, and please don't pay for the same items again until then: if it went through, your receipt will be in your email.";
