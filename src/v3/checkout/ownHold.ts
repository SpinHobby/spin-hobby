/*
 * The proof that this tab's unfinished checkout is the shopper's own (the server's orders/own-hold.ts). POST /checkout/intent
 * answers with a `holdToken`; it is sent back with every POST /cart/quote and POST /checkout/intent of this tab, so a checkout the
 * shopper left unpaid (the PayPal window closed, a 3-D Secure step abandoned, a payment that failed in the browser) never holds
 * its last unit or its single-use code against them, and a payment of theirs that is still being checked is never charged twice.
 * A token the server doesn't know proves nothing, so nothing breaks if it is lost or stale.
 *
 * Kept with it, for the tab only (memory, plus sessionStorage so a reload keeps them):
 *  - the order of the tab's latest checkout, so a payment whose answer never came back is recognised as theirs once it is recorded;
 *  - every unsure payment of its own the tab waits on (a quote said `paymentChecking`, or a payment answered 504
 *    PAYMENT_UNCONFIRMED), each with its order and what it held: a second unsure payment, for other items, is kept beside the first,
 *    and each is forgotten when it is settled. Until all are, emptying the cart keeps the token, the server's only way to refuse
 *    that guest a second charge, and a checkout of other items in the meantime says nothing about them;
 *  - the discount code applied, so a reload keeps it (the server still decides whether it applies);
 *  - who was signed in when they were kept: when the account changes (signed out, or someone else signed in on a shared computer or
 *    the convention device), all of it is forgotten, so nobody is shown another person's payment or cancels their checkout. One
 *    exception: a buyer signed out (or whose session was lost) while a payment of theirs is checked has it set aside, sent nowhere,
 *    so the page can say so and keep Pay off for those items; signing in again as them takes it back, anyone else drops it.
 * All of it is forgotten once the order is paid, or when the cart is emptied while nothing is waiting.
 */

const KEY = "spin.checkoutHold";
const ORDER_KEY = "spin.checkoutOrder";
const WAITING_KEY = "spin.checkoutWaiting";
const CODE_KEY = "spin.checkoutCode";
const OWNER_KEY = "spin.checkoutFor";
const PARKED_KEY = "spin.checkoutSetAside";
const KEYS = [KEY, ORDER_KEY, WAITING_KEY, CODE_KEY, OWNER_KEY];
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
  for (const key of KEYS) write(key, null);
}

/** The unsure payment this tab waits on: its order when known, and the items and code that checkout held. */
export interface WaitingOn {
  order: number | null;
  variationIds: string[];
  code: string | null;
}

/** A marker from before the order and items were kept ("1"): it waits on anything. */
const ANYTHING: WaitingOn = { order: null, variationIds: [], code: null };

function entry(on: unknown): WaitingOn {
  if (!on || typeof on !== "object") return { ...ANYTHING };
  const o = on as Partial<WaitingOn>;
  return {
    order: typeof o.order === "number" && Number.isInteger(o.order) && o.order > 0 ? o.order : null,
    variationIds: Array.isArray(o.variationIds) ? o.variationIds.filter((v): v is string => typeof v === "string") : [],
    code: typeof o.code === "string" && o.code ? o.code : null,
  };
}

/** Every unsure payment this tab waits on, the earliest first (empty when none). */
export function waitingList(): WaitingOn[] {
  return listOf(read(WAITING_KEY));
}
function listOf(kept: string | null): WaitingOn[] {
  if (kept === null) return [];
  try {
    const parsed: unknown = JSON.parse(kept);
    const list = (Array.isArray(parsed) ? parsed : [parsed]).map(entry);
    return list.length ? list : [{ ...ANYTHING }];
  } catch {
    return [{ ...ANYTHING }];
  }
}
/** One payment is kept as the single object earlier versions wrote, so a tab keeps its wait if the website is rolled back. */
function writeList(list: WaitingOn[]) {
  write(WAITING_KEY, list.length === 0 ? null : JSON.stringify(list.length === 1 ? list[0] : list));
}

/**
 * This tab's payment had no certain answer: it waits for the shop's payment check, and keeps its proof until then. A payment already
 * waited on keeps what was first kept for it; another one (a second unsure payment, for other items) is added beside it. With no
 * order known (a quote said `paymentChecking` before the tab knew its order), it is added only when no payment already waited on
 * holds one of these items or this code.
 */
export function markWaiting(on: WaitingOn) {
  const list = waitingList();
  const known = list.some((w) => (on.order === null ? covers(w, on) !== false : w.order === on.order));
  if (known) return;
  writeList([...list, entry(on)]);
}
/**
 * An unsure payment was settled (either way), or the check of it ended: it is no longer waited on. With no order given, nothing is
 * waited on any more (an API that never says how a payment ended). The token goes back to being forgotten with the cart once nothing
 * is waited on.
 */
export function stopWaiting(order?: number | null) {
  if (order === undefined) return write(WAITING_KEY, null);
  writeList(waitingList().filter((w) => w.order !== order));
}
/** This tab is waiting on an unsure payment of its own. */
export function waiting(): boolean {
  return read(WAITING_KEY) !== null;
}

/** The earliest payment this tab waits on, or null (waitingList has them all). A marker from before ("1") waits on anything. */
export function waitingOn(): WaitingOn | null {
  return waitingList()[0] ?? null;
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
 * An order of this tab was paid: it is no longer waited on (nor one waited on with no order known, which waits on anything). When
 * nothing else is waited on, everything is forgotten; while another payment of the tab is still being checked, its proof and what
 * it waits on stay.
 */
export function orderPaid(orderId: number) {
  const rest = waitingList().filter((w) => w.order !== null && w.order !== orderId);
  if (!rest.length) return forgetHold();
  writeList(rest);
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
  if (was !== null && was !== account) {
    const aside = setAside();
    if (was && !account && waiting()) {
      // signed out (or the session was lost) while a payment of theirs is checked: set aside, sent with nothing, until they're back
      const kept: Record<string, string | null> = {};
      for (const key of KEYS) kept[key] = read(key);
      forgetHold();
      write(PARKED_KEY, JSON.stringify({ account: was, kept }));
    } else {
      forgetHold();
      if (aside && account) {
        write(PARKED_KEY, null); // someone signed in: what was set aside goes, and comes back only if it is theirs
        if (aside.account === account) for (const key of KEYS) write(key, aside.kept[key] ?? null);
      }
    }
  }
  if (was !== account) write(OWNER_KEY, account);
}

interface SetAside {
  account: string;
  kept: Record<string, string | null>;
}
function setAside(): SetAside | null {
  try {
    const v = JSON.parse(read(PARKED_KEY) ?? "null") as SetAside | null;
    return v && typeof v.account === "string" && v.kept && typeof v.kept === "object" ? v : null;
  } catch {
    return null;
  }
}

/**
 * The items of the payments set aside when the buyer was signed out while they were checked (holdAccount), or null when nothing is
 * set aside. Only the items, never who or which order: whoever uses the tab now is told only that they were signed out.
 */
export function setAsideItems(): string[] | null {
  const aside = setAside();
  return aside ? listOf(aside.kept[WAITING_KEY] ?? null).flatMap((w) => w.variationIds) : null;
}
/** The buyer chose to go on without signing in: what was set aside is dropped (their receipt email still says how it ended). */
export function dropSetAside() {
  write(PARKED_KEY, null);
}

/** A /cart/quote or /checkout/intent body (an object, or the JSON of one) with this tab's proof added when it has one. */
export function withHold(body: string | Record<string, unknown>): string {
  const fields = typeof body === "string" ? (JSON.parse(body) as Record<string, unknown>) : body;
  const holdToken = holdProof();
  return JSON.stringify(holdToken ? { ...fields, holdToken } : fields);
}
