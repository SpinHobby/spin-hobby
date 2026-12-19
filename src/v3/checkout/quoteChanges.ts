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
  shippingOption?: { id: string; carrier: string; service: string } | null;
}

/** What the browser asked to be priced: the code and courier option it sent. */
export interface AskedFor {
  discountCode?: string;
  shippingOption?: string;
}

/**
 * Why paying stopped, when the server's totals differ from the ones on screen: the code is no longer available, a price changed,
 * an item sold or can't be had in that number, the courier option went. Ends with the new total when the cart can be paid as it
 * is now, and with what to do when it can't. Null when nothing the shopper would notice changed.
 */
export function changedReason(
  asked: AskedFor,
  shown: PricedCart | null,
  fresh: PricedCart,
  money: (cents: number) => string,
): string | null {
  const said: string[] = [];
  const code = asked.discountCode?.trim();
  if (code && !fresh.discount) {
    const why = fresh.discountMessage?.trim();
    said.push(
      `The code ${code.toUpperCase()} is no longer available${why ? ` (${why.replace(/\.$/, "")})` : ""}, so it has been taken off.`,
    );
  }
  if (fresh.warnings.length || !fresh.lines.length) said.push("Something in your cart sold or changed: see the note under your items.");
  else if (shown) {
    const before = new Map(shown.lines.map((l) => [l.variationId, l.unitPriceCents]));
    const repriced = fresh.lines.filter((l) => before.has(l.variationId) && before.get(l.variationId) !== l.unitPriceCents);
    for (const l of repriced)
      said.push(`The price of ${l.name} changed from ${money(before.get(l.variationId)!)} to ${money(l.unitPriceCents)}.`);
  }
  if (asked.shippingOption && fresh.shippingOption && fresh.shippingOption.id !== asked.shippingOption)
    said.push("The delivery option you picked isn't offered any more, so the next one is selected.");
  const canPay = fresh.lines.length > 0 && fresh.warnings.length === 0;
  if (!said.length) {
    if (!shown || shown.totalCents === fresh.totalCents) return canPay ? null : "Your cart changed. Update it to continue.";
    said.push("Your totals changed.");
  }
  said.push(canPay ? `Your new total is ${money(fresh.totalCents)}: check it, then pay again.` : "Update your cart to continue.");
  return said.join(" ");
}

/**
 * The code is what loses free shipping: the goods reach the free-shipping line before the code but not after it, and shipping is
 * charged. Says what each side comes to, so the shopper can decide; null in every other case (no code, free either way, pickup).
 * The pricing rule itself (free shipping judged after the discount) is the shop's and is not changed here.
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
  return `With this code your items come to ${money(after)}, under the ${money(thresholdCents)} for free shipping, so shipping is charged: the code takes off ${money(quote.discountCents)} and shipping costs ${money(quote.shippingCents)}.`;
}
