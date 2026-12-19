/*
 * The order this browser placed a moment ago, for the error screen (src/ErrorScreen.tsx). Checkout empties the cart before it shows
 * the confirmation, so a page that breaks right after paying must not say "your cart is saved": it says the order went through and
 * links to its status instead. Only "right after paying": the record lasts a few minutes, is forgotten as soon as a new purchase
 * starts (a line added to the cart, "Buy now", a new payment), and an order paid from the cart no longer counts once the cart holds
 * other lines than the ones paid for. (The cart is emptied in an effect, so a page that breaks while showing the confirmation can
 * still find the paid lines saved: those are the order's, not a new cart.) Best effort (storage may be blocked). No imports, so the error screen stays as light as it is.
 */

const KEY = "spinhobby-last-order";
/** The cart's own key (src/v3/storefront/data.ts), read here without importing the storefront. */
const CART_KEY = "spinhobby-cart-v3";
/** How long after paying the error screen still talks about that order. */
export const RECENT_ORDER_MS = 10 * 60_000;

/**
 * Called by checkout once the order is paid (or reserved), before the cart is emptied. `fromCart` is false for "Buy now", which
 * leaves the cart as it was, so the cart's lines say nothing about that order.
 */
export function rememberPlacedOrder(orderId: number, fromCart = true, now = Date.now()) {
  try {
    // the cart as it was paid for, to tell those lines (not yet cleared) from a cart filled again afterwards
    const cart = fromCart ? localStorage.getItem(CART_KEY) : null;
    localStorage.setItem(KEY, JSON.stringify({ orderId, at: now, fromCart, cart }));
  } catch {
    /* private mode or storage full: the error screen keeps its general words */
  }
}

/** A new purchase started: the error screen goes back to its general words. */
export function clearPlacedOrder() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing saved, or storage blocked: nothing to forget */
  }
}

/** The cart holds lines other than the ones that order paid for. */
function cartRefilled(paid: unknown): boolean {
  try {
    const raw = localStorage.getItem(CART_KEY);
    const lines = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(lines) && lines.length > 0 && raw !== paid;
  } catch {
    return false;
  }
}

/** The order placed in this browser in the last few minutes, or null (also when the cart it was paid from has filled again). */
export function recentPlacedOrder(now = Date.now()): number | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as {
      orderId?: unknown;
      at?: unknown;
      fromCart?: unknown;
      cart?: unknown;
    } | null;
    if (!saved || typeof saved.orderId !== "number" || !Number.isInteger(saved.orderId) || saved.orderId <= 0) return null;
    if (typeof saved.at !== "number" || now - saved.at < 0 || now - saved.at > RECENT_ORDER_MS) return null;
    if (saved.fromCart !== false && cartRefilled(saved.cart)) return null;
    return saved.orderId;
  } catch {
    return null;
  }
}
