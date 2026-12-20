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

/** What this tab knows: it is waiting on an unsure payment of its own, and the order of its latest checkout. */
export interface TabPayment {
  waiting: boolean;
  order: number | null;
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
  | { kind: "unknown" };

/**
 * What a fresh quote says about this tab's earlier payment, or null when there is nothing to say (still checking, or nothing of this
 * tab's). A payment that went through counts when the tab was waiting on one, or when it is the tab's own latest checkout (a
 * payment whose answer never reached the tab at all). That it didn't go through is said only to a tab that was waiting, since a tab
 * whose card was simply declined was told so already.
 */
export function outcomeOf(fresh: PaymentNews, tab: TabPayment): Outcome | null {
  if (fresh.paymentChecking) return null;
  const settled = fresh.paymentSettled;
  if (settled?.paid && (tab.waiting || (tab.order !== null && settled.orderId === tab.order))) return { kind: "paid", payment: settled };
  if (!tab.waiting) return null;
  if (settled && !settled.paid) return { kind: "unpaid" };
  if (settled === undefined && fresh.paymentChecking === undefined) return { kind: "unknown" };
  return { kind: "ended" };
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
