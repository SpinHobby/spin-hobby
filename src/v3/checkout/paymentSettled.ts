/*
 * What checkout does when this tab's earlier payment had no certain answer (a card charge whose answer was lost, a 504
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
}

/** The parts of a quote this reads. An API older than these fields sends neither (undefined, never null). */
export interface PaymentNews {
  paymentChecking?: string | null;
  paymentSettled?: SettledPayment | null;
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
 * the one it waits on, or its latest checkout (a payment whose answer never reached the tab at all). A tab waiting with no order
 * known (another device of the account) takes only "it went through", never another order's "didn't go through". That it didn't
 * go through is said only to a tab that was waiting, since a tab whose card was simply declined was told so already.
 */
export function outcomeOf(fresh: PaymentNews, tab: TabPayment): Outcome | null {
  if (fresh.paymentChecking) return null;
  const settled = fresh.paymentSettled;
  const ours = !!settled && (tab.order === null ? tab.waiting && settled.paid : settled.orderId === tab.order);
  if (!tab.waiting) return ours && settled?.paid ? { kind: "paid", payment: settled } : null;
  if (tab.covers === false) return { kind: "elsewhere" };
  if (ours && settled) return settled.paid ? { kind: "paid", payment: settled } : { kind: "unpaid" };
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
export function afterPurchase(
  lines: { variationId: string; quantity: number }[],
  bought: { variationId: string; quantity: number }[],
): { variationId: string; quantity: number }[] {
  const took = new Map<string, number>();
  for (const b of bought) took.set(b.variationId, (took.get(b.variationId) ?? 0) + b.quantity);
  return lines.map((l) => ({ variationId: l.variationId, quantity: Math.max(0, l.quantity - (took.get(l.variationId) ?? 0)) }));
}

/** Said once, when the earlier payment did not go through. */
export const NOT_PAID = "Your earlier payment didn't go through, so you haven't been charged. You can pay now.";
/** Said once, when the check ended and the server didn't say how (see Outcome "ended"). */
export const CHECK_ENDED =
  "We're no longer checking your earlier payment on this page. If it went through, your receipt will be in your email. Not sure? Write to us before you pay again:";
/** Added to the "still checking" message on the page that asks again by itself (every 30 seconds). */
export const UPDATES_ITSELF = "This page updates by itself.";
