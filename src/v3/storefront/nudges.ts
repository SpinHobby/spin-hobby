// Small, honest nudges that help shoppers decide: how far they are from free shipping, and how long a pre-order stays open.
// Everything here comes from real data (the cart, the store's settings, the product's order-by date). Never invent urgency
// (fake timers, "12 people are viewing this"): shoppers notice, and it costs the shop their trust.
import { price, storeFormat, type Currency } from "../format";
import { isOn } from "../../features";
import { shopDayEndIso } from "../../shopTime.js";
import { track } from "../../lib/analytics";
import type { ToastInput } from "../../components/hooks";

/** Cents still needed for free shipping (0 once reached, or when the store has no threshold). */
export function shippingGap(subtotalCents: number) {
  const threshold = storeFormat.freeShippingThresholdCents;
  return threshold ? Math.max(threshold - subtotalCents, 0) : 0;
}

/** How close a cart total is to free shipping, 0 to 1; undefined when the store has no threshold (the same maths as `shippingGap`). */
export function shippingProgress(subtotalCents: number) {
  const threshold = storeFormat.freeShippingThresholdCents;
  return threshold ? Math.min(Math.max(subtotalCents / threshold, 0), 1) : undefined;
}

/** The toast after adding to the cart: says how close the cart now is to free shipping, or that it just got there. */
export function addedMessage(base: string, beforeCents: number, afterCents: number, currency: Currency) {
  const gap = shippingGap(afterCents);
  if (gap > 0) return `${base} · ${price(gap, currency)} away from free shipping`;
  if (shippingGap(beforeCents) > 0) return `${base} · you've unlocked free shipping`;
  return base;
}

/** The text of the add-to-cart toast with the Finds toast on: "On your shelf." and what is left to free shipping, from the real cart. */
export function shelfToastText(afterCents: number, currency: Currency, lead = "On your shelf.") {
  const gap = shippingGap(afterCents);
  if (gap > 0) return `${lead} ${price(gap, currency)} to free shipping.`;
  // With no threshold set there is nothing to promise, so only the first sentence.
  return storeFormat.freeShippingThresholdCents ? `${lead} You have free shipping.` : lead;
}

/**
 * What to show after something is added: the old one-line message, or with `findsToast` on the shelf text and a "View cart" button.
 * `lead` is the first sentence with `findsToast` on, for when the shopper should still see what went in (an item's name, a pre-order).
 */
export function addedToast(
  base: string,
  beforeCents: number,
  afterCents: number,
  currency: Currency,
  onViewCart: () => void,
  lead?: string,
): ToastInput {
  if (!isOn("findsToast")) return addedMessage(base, beforeCents, afterCents, currency);
  return {
    text: shelfToastText(afterCents, currency, lead),
    actionLabel: "View cart",
    progress: isOn("actionMotion") ? shippingProgress(afterCents) : undefined,
    onAction: () => {
      track("toast_cart_click");
      onViewCart();
    },
  };
}

/** Whole days left to pre-order (0 = the last day, which ends at midnight on the shop's clock), or null without a date or once it has passed. */
export function daysToOrderBy(orderByDate: string | null | undefined, now = new Date()) {
  const last = shopDayEndIso(orderByDate);
  if (!last) return null;
  const end = new Date(last);
  const ms = end.getTime() - now.getTime();
  if (ms < 0) return null;
  return Math.floor(ms / 86_400_000);
}

/** "Last day to order", "Closes in 3 days": only when a pre-order closes within `within` days. */
export function closingLabel(orderByDate: string | null | undefined, within = 7) {
  const d = daysToOrderBy(orderByDate);
  if (d === null || d > within) return null;
  return d === 0 ? "Last day to order" : `Closes in ${d} day${d === 1 ? "" : "s"}`;
}
