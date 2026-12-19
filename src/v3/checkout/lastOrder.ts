/*
 * The order this browser placed a moment ago, for the error screen (src/ErrorScreen.tsx). Checkout empties the cart before it shows
 * the confirmation, so a page that breaks right after paying must not say "your cart is saved": it says the order went through and
 * links to its status instead. Kept in localStorage for half an hour; best effort (storage may be blocked). No imports, so the
 * error screen stays as light as it is.
 */

const KEY = "spinhobby-last-order";
/** How long after paying the error screen still talks about that order. */
export const RECENT_ORDER_MS = 30 * 60_000;

/** Called by checkout once the order is paid (or reserved), before the cart is emptied. */
export function rememberPlacedOrder(orderId: number, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ orderId, at: now }));
  } catch {
    /* private mode or storage full: the error screen keeps its general words */
  }
}

/** The order placed in this browser in the last half hour, or null. */
export function recentPlacedOrder(now = Date.now()): number | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { orderId?: unknown; at?: unknown } | null;
    if (!saved || typeof saved.orderId !== "number" || !Number.isInteger(saved.orderId) || saved.orderId <= 0) return null;
    if (typeof saved.at !== "number" || now - saved.at < 0 || now - saved.at > RECENT_ORDER_MS) return null;
    return saved.orderId;
  } catch {
    return null;
  }
}
