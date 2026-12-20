/*
 * The proof that this tab's unfinished checkout is the shopper's own (the server's orders/own-hold.ts). POST /checkout/intent
 * answers with a `holdToken`; it is sent back with every POST /cart/quote and POST /checkout/intent of this tab, so a checkout the
 * shopper left unpaid (the PayPal window closed, a 3-D Secure step abandoned, a payment that failed in the browser) never holds
 * its last unit or its single-use code against them, and a payment of theirs that is still being checked is never charged twice.
 * A token the server doesn't know proves nothing, so nothing breaks if it is lost or stale.
 *
 * Kept with it, for the tab only (memory, plus sessionStorage so a reload keeps them):
 *  - the order of the tab's latest checkout, so a payment whose answer never came back is recognised as theirs once it is recorded;
 *  - that the tab is waiting on an unsure payment of its own (a quote said `paymentChecking`, or a payment answered 504
 *    PAYMENT_UNCONFIRMED), with that order and what it held: until that is settled, emptying the cart keeps the token, the
 *    server's only way to refuse that guest a second charge, and a checkout of other items in the meantime says nothing about it;
 *  - the discount code applied, so a reload keeps it (the server still decides whether it applies);
 *  - who was signed in when they were kept: when the account changes (signed out, or someone else signed in on a shared computer or
 *    the convention device), all of it is forgotten, so nobody is shown another person's payment or cancels their checkout.
 * All of it is forgotten once the order is paid, or when the cart is emptied while nothing is waiting.
 */

const KEY = "spin.checkoutHold";
const ORDER_KEY = "spin.checkoutOrder";
const WAITING_KEY = "spin.checkoutWaiting";
const CODE_KEY = "spin.checkoutCode";
const OWNER_KEY = "spin.checkoutFor";
const SHAPE = /^[A-Za-z0-9_-]{43}$/;
/** What this page remembers when sessionStorage is blocked or full. */
const memory = new Map<string, string>();

function read(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null; // storage blocked: only what this page remembers
  }
}
function write(key: string, value: string | null) {
  if (value === null) memory.delete(key);
  else memory.set(key, value);
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    /* private mode or storage full: kept in memory for this page */
  }
}

/** The token of this tab's latest checkout, or null. */
export function holdProof(): string | null {
  const kept = read(KEY);
  return kept && SHAPE.test(kept) ? kept : null;
}

/**
 * Keeps the token a new checkout came back with (it replaces the earlier one, whose checkout the server just let go), and that
 * checkout's order. An API without tokens sends none: the order is still kept.
 */
export function keepHold(token: unknown, orderId?: unknown) {
  if (typeof orderId === "number" && Number.isInteger(orderId) && orderId > 0) write(ORDER_KEY, String(orderId));
  if (typeof token !== "string" || !SHAPE.test(token)) return;
  write(KEY, token);
}

/** The order of this tab's latest checkout, or null. */
export function tabOrder(): number | null {
  const id = Number(read(ORDER_KEY));
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** The order was paid, or the cart emptied with nothing waiting, or the account changed: nothing of this tab is waiting any more. */
export function forgetHold() {
  for (const key of [KEY, ORDER_KEY, WAITING_KEY, CODE_KEY, OWNER_KEY]) write(key, null);
}

/** The unsure payment this tab waits on: its order when known, and the items and code that checkout held. */
export interface WaitingOn {
  order: number | null;
  variationIds: string[];
  code: string | null;
}

/**
 * This tab's payment had no certain answer: it waits for the shop's payment check, and keeps its proof until then. What it waits on
 * is kept from the first time it is marked, so a later checkout of other items doesn't replace it.
 */
export function markWaiting(on: WaitingOn) {
  if (waiting()) return;
  write(WAITING_KEY, JSON.stringify(on));
}
/** The unsure payment was settled (either way): the token goes back to being forgotten with the cart. */
export function stopWaiting() {
  write(WAITING_KEY, null);
}
/** This tab is waiting on an unsure payment of its own. */
export function waiting(): boolean {
  return read(WAITING_KEY) !== null;
}

/** What this tab waits on, or null. A marker from before the order and items were kept ("1") waits on anything. */
export function waitingOn(): WaitingOn | null {
  const kept = read(WAITING_KEY);
  if (kept === null) return null;
  try {
    const on = JSON.parse(kept) as Partial<WaitingOn> | null;
    if (on && typeof on === "object")
      return {
        order: typeof on.order === "number" && Number.isInteger(on.order) && on.order > 0 ? on.order : null,
        variationIds: Array.isArray(on.variationIds) ? on.variationIds.filter((v): v is string => typeof v === "string") : [],
        code: typeof on.code === "string" && on.code ? on.code : null,
      };
  } catch {
    /* the older marker */
  }
  return { order: null, variationIds: [], code: null };
}

/**
 * Whether a quote of these items and this code can say how the waited-on payment ended: it holds one of that checkout's items
 * (true), or only its code ("code"). The server answers for a code only when it is limited in uses (a reusable public code may be
 * used on other items meanwhile: the API's QuoteService OWN_ORDER_ABOUT), so its silence on a quote that shares only the code is no news.
 */
export function covers(on: WaitingOn, asked: { variationIds: string[]; code: string | null }): boolean | "code" {
  if (!on.variationIds.length && !on.code) return true;
  if (asked.variationIds.some((v) => on.variationIds.includes(v))) return true;
  const code = (c: string | null) => c?.trim().toUpperCase() || null;
  return !!on.code && code(on.code) === code(asked.code) ? "code" : false;
}

/**
 * An order of this tab was paid. When it is the one the tab waits on (or nothing waits), everything is forgotten; when another
 * payment of the tab is still being checked, its proof and what it waits on stay.
 */
export function orderPaid(orderId: number) {
  const on = waitingOn();
  if (!on || on.order === null || on.order === orderId) return forgetHold();
  write(ORDER_KEY, null);
  write(CODE_KEY, null);
}

/**
 * The cart was emptied: the tab has no unfinished checkout to send back, so everything is forgotten, unless its payment is still
 * being checked (the proof is then what keeps a second checkout from charging again). Returns whether it was forgotten.
 */
export function cartEmptied(): boolean {
  if (waiting()) return false;
  forgetHold();
  return true;
}

/** The code applied in this tab, kept across a reload. */
export function rememberedCode(): string {
  return read(CODE_KEY) ?? "";
}
export function rememberCode(code: string) {
  write(CODE_KEY, code.trim() ? code.trim() : null);
}

/**
 * Who is signed in now ("" for a guest), told on every render of checkout before anything is sent: what the tab kept for someone
 * else is forgotten first.
 */
export function holdAccount(account: string) {
  const was = read(OWNER_KEY);
  if (was !== null && was !== account) forgetHold();
  if (was !== account) write(OWNER_KEY, account);
}

/** A /cart/quote or /checkout/intent body (an object, or the JSON of one) with this tab's proof added when it has one. */
export function withHold(body: string | Record<string, unknown>): string {
  const fields = typeof body === "string" ? (JSON.parse(body) as Record<string, unknown>) : body;
  const holdToken = holdProof();
  return JSON.stringify(holdToken ? { ...fields, holdToken } : fields);
}
