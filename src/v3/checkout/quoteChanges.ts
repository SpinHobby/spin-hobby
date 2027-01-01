/*
 * Plain words for what moved between the totals a shopper saw at checkout and the server's own. Kept free of imports (the money
 * format comes in as a parameter) so `npm run test:checkout` can run it under Node as it is.
 */

/** The parts of a quote (POST /cart/quote, or the one a 409 CART_CHANGED carries) these sentences read. */
export interface PricedCart {
  lines: { variationId: string; name: string; unitPriceCents: number; quantity: number }[];
  subtotalCents: number;
  discountCents: number;
  discount: { code: string } | null;
  discountMessage: string | null;
  shippingCents: number;
  totalCents: number;
  warnings: { message: string }[];
  /** The courier option priced, with what the courier charges (`fullCents`) before the free-shipping rule. */
  shippingOption?: { id: string; carrier: string; service: string; fullCents?: number } | null;
  /** Every option offered, cheapest first (older APIs send none). */
  shippingOptions?: { fullCents: number }[];
  /** The buyer's own earlier payment for this cart is still being checked: the server's words for it (older APIs send none). */
  paymentChecking?: string | null;
}

/** What the browser asked to be priced: the code and courier option it sent. */
export interface AskedFor {
  discountCode?: string;
  shippingOption?: string;
}

/**
 * One sentence for a code the server took off. Its reasons (spin-hobby-server src/modules/discounts/discount-math.ts) all read
 * "That code ...": "isn't valid", "isn't active yet", "has expired", "has been used up", "needs an order of $50.00 or more", so the
 * sentence names the code in their place. Any other wording is kept as the server's own sentence after the plain one.
 */
function codeDropped(code: string, why: string): string {
  const reason = /^That code (.+?)\.?$/.exec(why)?.[1];
  if (reason) return `The code ${code} ${reason}, so it has been taken off.`;
  return `The code ${code} is no longer available, so it has been taken off.${why ? ` ${/[.!?]$/.test(why) ? why : `${why}.`}` : ""}`;
}

/** By the Pay button, once a code that applied is taken off: the server's own reason, and the total now ("": not known). */
export function codeTakenOff(code: string, why: string, total: string): string {
  return `The code ${code.toUpperCase()} has been taken off. ${why}${total && ` Your total is now ${total}.`}`;
}

/** By the delivery options and the Pay button, once the option the shopper chose went: what is selected in its place. */
export function optionReplaced(chosen: string, selected: string, offeredAgain: boolean): string {
  const why = offeredAgain ? "is offered again, but" : "isn't offered for this order any more.";
  return `${chosen} ${why} ${selected} is selected: check it before you pay.`;
}

/**
 * Why paying stopped, when the server's totals differ from the ones on screen: the code is no longer available, a price changed,
 * an item sold or can't be had in that number, the courier option went. Ends with the new total when the cart can be paid as it
 * is now, and with what to do when it can't. Null when nothing the shopper would notice changed. While the buyer's own earlier
 * payment for this cart is still being checked (`paymentChecking`), only the server's words for that: nothing sold and no code was
 * lost, they must just not pay again yet.
 */
export function changedReason(
  asked: AskedFor,
  shown: PricedCart | null,
  fresh: PricedCart,
  money: (cents: number) => string,
): string | null {
  // their own earlier charge may still go through: nothing sold and no code was lost, they must just not pay again yet
  if (fresh.paymentChecking) return fresh.paymentChecking;
  const said: string[] = [];
  const code = asked.discountCode?.trim();
  if (code && !fresh.discount) said.push(codeDropped(code.toUpperCase(), fresh.discountMessage?.trim() ?? ""));
  if (fresh.warnings.length || !fresh.lines.length) said.push("Something in your cart sold or changed: see the note above.");
  else if (shown) {
    const before = new Map(shown.lines.map((l) => [l.variationId, l.unitPriceCents]));
    const repriced = fresh.lines.filter((l) => before.has(l.variationId) && before.get(l.variationId) !== l.unitPriceCents);
    for (const l of repriced)
      said.push(`The price of ${l.name} changed from ${money(before.get(l.variationId)!)} to ${money(l.unitPriceCents)}.`);
  }
  if (asked.shippingOption && fresh.shippingOption && fresh.shippingOption.id !== asked.shippingOption)
    said.push("The delivery option shown isn't offered any more, so the next one is selected.");
  const canPay = fresh.lines.length > 0 && fresh.warnings.length === 0;
  if (!said.length) {
    if (!shown || shown.totalCents === fresh.totalCents) return canPay ? null : "Your cart changed. Update it to continue.";
    said.push("Your totals changed.");
  }
  said.push(canPay ? `Your new total is ${money(fresh.totalCents)}: check it, then pay again.` : "Update your cart to continue.");
  return said.join(" ");
}

/**
 * The code is what loses free shipping: the goods reach the free-shipping line before the code but not after it, so the chosen option
 * costs more with the code than without. Says what the code takes off and what shipping comes to either way, so the shopper can
 * decide; null in every other case (no code, the same shipping either way, pickup). Above the line the server makes the cheapest option
 * free and takes its price off every other one (the API's src/modules/shipping/shipping-math.ts), so an express option is never free:
 * without the code it costs its courier price less the cheapest one's. The pricing rule itself (free shipping judged after the
 * discount) is the shop's and is not changed here.
 */
export function codeLosesFreeShipping(
  quote: PricedCart | null,
  thresholdCents: number,
  pickup: boolean,
  money: (cents: number) => string,
): string | null {
  if (!quote || pickup || !quote.discount || quote.discountCents <= 0 || quote.shippingCents <= 0) return null;
  const before = quote.subtotalCents;
  const after = before - quote.discountCents;
  if (before < thresholdCents || after >= thresholdCents) return null;
  // what the chosen option would cost over the line; without option prices (older APIs) the one option is the free one
  const full = quote.shippingOption?.fullCents;
  const cheapest = quote.shippingOptions?.length ? Math.min(...quote.shippingOptions.map((o) => o.fullCents)) : null;
  const withoutCode = full != null && cheapest != null ? Math.max(full - cheapest, 0) : 0;
  if (quote.shippingCents <= withoutCode) return null;
  const otherwise = withoutCode > 0 ? money(withoutCode) : "free";
  return `With this code your items come to ${money(after)}, under the ${money(thresholdCents)} for free shipping: the code takes off ${money(quote.discountCents)}, and shipping is ${money(quote.shippingCents)} instead of ${otherwise}.`;
}

/**
 * The server's refusals at payment that close the order because the totals behind it moved, before any money did (the API's
 * OrdersService.assertCapturable and beginCapture): an item sold a moment ago, also on a retry (ORDER_EXPIRED, which a checkout
 * that ran out of time answers too), or a single-use code another buyer used up meanwhile (DISCOUNT_USED_UP). Checkout then asks
 * for its totals again at once, so the summary beside the reason shows what the server now says (the item that sold, the code taken
 * off) instead of the old totals until the next press. Not "still checking" (PAYMENT_UNCONFIRMED): that order keeps its hold and
 * nothing moved; not a refused payment (PAYMENT_DECLINED): the item and the code are freed for this buyer and the totals stand.
 */
export function totalsMovedBy(error: unknown): boolean {
  const code = (error as { payload?: { code?: unknown } } | null)?.payload?.code;
  return code === "ORDER_EXPIRED" || code === "DISCOUNT_USED_UP";
}

/**
 * The provider gave no certain answer to this payment (504 PAYMENT_UNCONFIRMED, from /square/payments, /paypal/capture, the test
 * payment, or /checkout/intent while an earlier one is being checked): it may still go through. Checkout stops paying at once (the
 * buttons off, one message, the totals asked again and again every 30 seconds) until the server's quote says how it ended.
 */
export function unconfirmedBy(error: unknown): boolean {
  return (error as { payload?: { code?: unknown } } | null)?.payload?.code === "PAYMENT_UNCONFIRMED";
}

/** The refusals of a charge that say why, and that no money moved. */
const NOTHING_TAKEN = new Set<unknown>(["PAYMENT_DECLINED", "ORDER_EXPIRED", "DISCOUNT_USED_UP"]);
/** The 4xx that settle nothing without one of those codes. */
const UNDECIDED = new Set([402, 408, 409]);

/**
 * The charge was refused and no money moved: a refusal that says so, or a request the shop turned away before it asked for the money
 * (a 4xx). A 402 or 409 without one of those codes settles nothing (the provider hasn't completed the payment yet, or the order is no
 * longer waiting to be paid), and neither does a dropped connection, a 408 (something in between gave up waiting) or a 5xx: that
 * charge may have gone through.
 */
export function refusedForCertain(error: unknown): boolean {
  const { status, payload } = (error ?? {}) as { status?: unknown; payload?: { code?: unknown } };
  if (NOTHING_TAKEN.has(payload?.code)) return true;
  return typeof status === "number" && status >= 400 && status < 500 && !UNDECIDED.has(status);
}

/** The provider refused the card or account, so the server says of this order that nothing was taken (`paymentSettled`). */
export function declinedBy(error: unknown): boolean {
  return (error as { payload?: { code?: unknown } } | null)?.payload?.code === "PAYMENT_DECLINED";
}

/**
 * A request that ended without a certain answer: no answer at all (the connection dropped, status 0), or a server error. Pricing the
 * cart is then tried again by itself, and after a checkout that could not be made the totals are asked for again.
 */
export function noCertainAnswer(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && (status === 0 || status >= 500);
}
