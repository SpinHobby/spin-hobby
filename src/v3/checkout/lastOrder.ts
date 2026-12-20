/*
 * The order this browser placed a moment ago, for the error screen (src/ErrorScreen.tsx). Checkout empties the cart before it shows
 * the confirmation, so a page that breaks right after paying must not say "your cart is saved": it says the order went through and
 * links to its status instead. Only "right after paying": the record lasts a few minutes, is forgotten as soon as a new purchase
 * starts (a line added to the cart, "Buy now", a new payment), and an order paid from the cart no longer counts once the cart holds
 * other lines than the ones paid for. (The cart is emptied in an effect, so a page that breaks while showing the confirmation can
 * still find the paid lines saved: those are the order's, not a new cart.) Best effort (storage may be blocked). No imports, so the error screen stays as light as it is.
 * The record keeps the order number, the time and a fingerprint of the cart as paid for (never the cart's items or prices), and is
 * removed when it is found too old.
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
    const raw = fromCart ? localStorage.getItem(CART_KEY) : null;
    localStorage.setItem(KEY, JSON.stringify({ orderId, at: now, fromCart, cart: raw === null ? null : fingerprint(raw) }));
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

/**
 * A short fingerprint of the saved cart (its length and a 32-bit FNV-1a hash of its text): enough to tell the cart as paid for from a
 * different one, with nothing of its items or prices in it.
 */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

/** The cart holds lines other than the ones that order paid for (`paid`: the fingerprint of the cart as paid for). */
function cartRefilled(paid: unknown): boolean {
  try {
    const raw = localStorage.getItem(CART_KEY);
    const lines = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(lines) && lines.length > 0 && (raw === null || fingerprint(raw) !== paid);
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
    if (!saved) return null;
    if (typeof saved.orderId !== "number" || !Number.isInteger(saved.orderId) || saved.orderId <= 0 || typeof saved.at !== "number") {
      clearPlacedOrder(); // not a record this code wrote
      return null;
    }
    if (now - saved.at > RECENT_ORDER_MS) {
      clearPlacedOrder(); // too old to talk about: removed, not just ignored
      return null;
    }
    if (now - saved.at < 0) return null;
    if (saved.fromCart !== false && cartRefilled(saved.cart)) return null;
    return saved.orderId;
  } catch {
    clearPlacedOrder(); // unreadable: removed
    return null;
  }
}
