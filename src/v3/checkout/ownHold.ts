/*
 * The proof that this tab's unfinished checkout is the shopper's own (the server's orders/own-hold.ts). POST /checkout/intent
 * answers with a `holdToken`; it is sent back with every POST /cart/quote and POST /checkout/intent of this tab, so a checkout the
 * shopper left unpaid (the PayPal window closed, a 3-D Secure step abandoned, a payment that failed in the browser) never holds
 * its last unit or its single-use code against them. Kept for the tab only (memory, plus sessionStorage so a reload keeps it), and
 * forgotten once the order is paid or the cart is emptied. A token the server doesn't know proves nothing, so nothing breaks if it
 * is lost or stale.
 */

const KEY = "spin.checkoutHold";
const SHAPE = /^[A-Za-z0-9_-]{43}$/;
let held: string | null = null;

/** The token of this tab's latest checkout, or null. */
export function holdProof(): string | null {
  if (held) return held;
  try {
    const kept = sessionStorage.getItem(KEY);
    return kept && SHAPE.test(kept) ? kept : null;
  } catch {
    return null; // storage blocked: only what this page remembers
  }
}

/** Keeps the token a new checkout came back with (it replaces the earlier one, whose checkout the server just let go). */
export function keepHold(token: unknown) {
  if (typeof token !== "string" || !SHAPE.test(token)) return;
  held = token;
  try {
    sessionStorage.setItem(KEY, token);
  } catch {
    /* private mode or storage full: kept in memory for this page */
  }
}

/** The order was paid, or the cart emptied: nothing of this tab is waiting any more. */
export function forgetHold() {
  held = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}

/** A /cart/quote or /checkout/intent body (an object, or the JSON of one) with this tab's proof added when it has one. */
export function withHold(body: string | Record<string, unknown>): string {
  const fields = typeof body === "string" ? (JSON.parse(body) as Record<string, unknown>) : body;
  const holdToken = holdProof();
  return JSON.stringify(holdToken ? { ...fields, holdToken } : fields);
}
