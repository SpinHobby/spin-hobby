/*
 * The proof that this tab's unfinished checkout is the shopper's own (the server's orders/own-hold.ts). POST /checkout/intent
 * answers with a `holdToken`; it is sent back with every POST /cart/quote and POST /checkout/intent of this tab, so a checkout the
 * shopper left unpaid (the PayPal window closed, a 3-D Secure step abandoned, a payment that failed in the browser) never holds
 * its last unit or its single-use code against them, and a payment of theirs that is still being checked is never charged twice.
 * A token the server doesn't know proves nothing, so nothing breaks if it is lost or stale.
 *
 * Kept with it, for the tab only (memory, plus sessionStorage so a reload keeps them):
 *  - the tab's latest checkout (its order and what it held), so a payment whose answer never came back is recognised as theirs once it
 *    is recorded, and a payment of other items (another device of the account) is never taken for it;
 *  - every payment of its own the tab waits on, each with its order and what it held: a charge from the moment it is asked for until
 *    its answer comes (so leaving the page, a dropped connection or a change of account can't lose it), and one a quote said
 *    `paymentChecking` about. A second one, for other items, is kept beside the first, and each is forgotten when it is settled. One the
 *    server has nothing to say about (staff cancelled it unanswered, the charge never reached the shop) is kept too, with since when
 *    (`unansweredSince`): it may still go through. Until all are settled, emptying the cart keeps the token, the server's only way to
 *    refuse that guest a second charge, and a checkout of other items in the meantime says nothing about them;
 *  - the email sent with each of those orders, and with the one placed last, so a confirmation names the address its receipt went to
 *    even if the form was changed since;
 *  - the discount code applied, so a reload keeps it (the server still decides whether it applies);
 *  - who was signed in when they were kept: when the account changes (signed out, or someone else signed in on a shared computer or
 *    the convention device), all of it is forgotten, so nobody is shown another person's payment or cancels their checkout. One
 *    exception: a buyer signed out (or whose session was lost) while a payment of theirs is checked has it set aside, sent nowhere,
 *    so the page can say so and keep Pay off for those items; signing in again as them takes it back, anyone else drops it. The other:
 *    a guest who signs in while a payment made in this tab is checked keeps the wait and its proof, since their account
 *    can't prove that payment to the server.
 * All of it is forgotten once the order is paid, or when the cart is emptied while nothing is waiting, except the order placed last and
 * its email: a reload of its confirmation needs them, until the next order or a change of account.
 */

const KEY = "spin.checkoutHold";
const ORDER_KEY = "spin.checkoutOrder";
const WAITING_KEY = "spin.checkoutWaiting";
const CODE_KEY = "spin.checkoutCode";
const OWNER_KEY = "spin.checkoutFor";
const PARKED_KEY = "spin.checkoutSetAside";
const PLACED_KEY = "spin.checkoutPlaced";
const KEYS = [KEY, ORDER_KEY, WAITING_KEY, CODE_KEY, OWNER_KEY];
const SHAPE = /^[A-Za-z0-9_-]{43}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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
 * checkout's order with what it held. An API without tokens sends none: the order is still kept.
 */
export function keepHold(token: unknown, orderId?: unknown, held: Partial<Held> & { email?: string } = {}) {
  const latest = entry({ ...held, order: orderId });
  if (latest.order !== null) write(ORDER_KEY, JSON.stringify(latest));
  if (typeof token !== "string" || !SHAPE.test(token)) return;
  if (token !== holdProof()) writeList(provenBy(waitingList(), holdProof()));
  write(KEY, token);
}

/** This tab's latest checkout, or null. One kept by an earlier version is its order alone, with nothing known of what it held. */
export function tabCheckout(): WaitingOn | null {
  try {
    const kept: unknown = JSON.parse(read(ORDER_KEY) ?? "null");
    const latest = entry(typeof kept === "number" ? { order: kept } : kept);
    return latest.order === null ? null : latest;
  } catch {
    return null;
  }
}
/** The order of this tab's latest checkout, or null. */
export function tabOrder(): number | null {
  return tabCheckout()?.order ?? null;
}

/** The order was paid, or the cart emptied with nothing waiting, or the account changed: nothing of this tab is waiting any more. */
export function forgetHold() {
  for (const key of KEYS) write(key, null);
}

/** What a checkout held: its items and code, and whether it was "Buy now" (one item apart from the cart) rather than the cart. */
export interface Held {
  variationIds: string[];
  code: string | null;
  buyNow?: true;
}
/** The unsure payment this tab waits on: its order when known, and what that checkout held. */
export interface WaitingOn extends Held {
  order: number | null;
  /** The email sent with that order. */
  email?: string;
  /** The server said a payment is being checked without naming it, and `order` is only the tab's latest checkout of these items. */
  guessed?: true;
  /** Its own proof, when the tab's token is no longer the one that proves it. */
  holdToken?: string;
  /** The shop said it was paid after the buyer had left the page: what it bought is out of the cart already. */
  taken?: true;
  /** Since when (ms) the server, asked about it, has had nothing to say: whether it went through isn't known. */
  unansweredSince?: number;
}

/** A marker from before the order and items were kept ("1"): it waits on anything. */
const ANYTHING: WaitingOn = { order: null, variationIds: [], code: null };

function entry(on: unknown): WaitingOn {
  if (!on || typeof on !== "object") return { ...ANYTHING };
  const o = on as Partial<Record<keyof WaitingOn, unknown>>;
  return {
    order: typeof o.order === "number" && Number.isInteger(o.order) && o.order > 0 ? o.order : null,
    variationIds: Array.isArray(o.variationIds) ? o.variationIds.filter((v): v is string => typeof v === "string") : [],
    code: typeof o.code === "string" && o.code ? o.code : null,
    ...(o.buyNow === true ? { buyNow: true } : {}),
    ...(typeof o.email === "string" && EMAIL.test(o.email) ? { email: o.email } : {}),
    ...(o.guessed === true ? { guessed: true } : {}),
    ...(typeof o.holdToken === "string" && SHAPE.test(o.holdToken) ? { holdToken: o.holdToken } : {}),
    ...(o.taken === true ? { taken: true } : {}),
    ...(typeof o.unansweredSince === "number" ? { unansweredSince: o.unansweredSince } : {}),
  };
}

/** Which order this payment made isn't known for certain: news of another order for its items may be its own. */
export const orderUnsure = (on: WaitingOn) => on.order === null || !!on.guessed;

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
  write(WAITING_KEY, packed(list));
}
const packed = (list: WaitingOn[]) => (list.length === 0 ? null : JSON.stringify(list.length === 1 ? list[0] : list));
/** These payments, each keeping `token` as its proof unless it has its own: for when another token becomes the tab's. */
const provenBy = (list: WaitingOn[], token: string | null) => list.map((w) => entry({ holdToken: token, ...w }));
/** The same payment waited on: by its order, or by its items when no order is known. */
export const sameWait = (a: WaitingOn, b: WaitingOn) =>
  a.order === b.order && (a.order !== null || a.variationIds.join() === b.variationIds.join());

/**
 * This tab asks for a payment, or one had no certain answer: it waits for the shop's word, and keeps its proof until then. A payment already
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
 * The server says a payment of the buyer's own for these items or this code is being checked, but not which order: one already waited
 * on, else the tab's latest checkout when that held one of these items (a guess: the payment may still be another device's), else a
 * payment the tab doesn't know (made on another device).
 */
export function markChecked(asked: Held) {
  if (waitingList().some((w) => covers(w, asked) !== false)) return;
  const latest = tabCheckout();
  const own = latest && covers(latest, asked) === true ? latest : null;
  // an order kept by an earlier version came with nothing it held: what was asked about stands for it
  const on = own?.variationIds.length ? own : { ...asked, order: own?.order ?? null };
  markWaiting(own ? { ...on, guessed: true } : on);
}
/**
 * An unsure payment was settled (either way): it is no longer waited on. With nothing given, nothing is waited on any more (an API that
 * never says how a payment ended). The token goes back to being forgotten with the cart once nothing is waited on.
 */
export function stopWaiting(on?: WaitingOn) {
  if (!on) return write(WAITING_KEY, null);
  writeList(waitingList().filter((w) => !sameWait(w, on)));
  if (on.order !== null && on.order === tabOrder()) write(ORDER_KEY, null);
}
/**
 * This payment no longer holds anything up: it was refused for certain, or the buyer chose to pay again without knowing. Its order
 * stays the tab's latest checkout, so news that it was paid after all is still taken as the tab's own.
 */
export function letGo(on: WaitingOn) {
  writeList(waitingList().filter((w) => !sameWait(w, on)));
  dropAside(on.order);
}
/** The server has nothing to say about this payment: it stays waited on, since it may still go through. */
export function markUnanswered(on: WaitingOn, now = Date.now()) {
  writeList(waitingList().map((w) => (sameWait(w, on) ? { ...w, unansweredSince: now } : w)));
}
/** The server is checking this payment after all. */
export function markAnswered(on: WaitingOn) {
  writeList(waitingList().map((w) => (sameWait(w, on) ? { ...w, unansweredSince: undefined } : w)));
}
/**
 * What this order bought is being taken out of the cart now. False when that was done already, or its news came another way first: the
 * units are then left alone, since any in the cart by now are for another order.
 */
export function markTaken(order: number): boolean {
  const mark = (w: WaitingOn): WaitingOn => (w.order === order ? { ...w, taken: true } : w);
  const waits = (list: WaitingOn[]) => list.some((w) => w.order === order && !w.taken);
  if (waits(waitingList())) writeList(waitingList().map(mark));
  else if (waits(asideList())) changeAside((list) => list.map(mark));
  else return false;
  const latest = tabCheckout();
  if (latest?.order === order) write(ORDER_KEY, JSON.stringify(mark(latest)));
  return true;
}
/** What this order bought is out of the cart already (markTaken). */
export function alreadyTaken(orderId: number): boolean {
  return [...waitingList(), tabCheckout()].some((w) => w?.order === orderId && w.taken);
}

const pages = new Set<() => void>();
/** Calls `fn` when a charge asked for by a page the buyer has left begins or ends. Returns how to stop. */
export function onLeftCharge(fn: () => void) {
  pages.add(fn);
  return () => {
    pages.delete(fn);
  };
}
/** A charge outlives the page that asked for it (Back was pressed): the checkout page open now, if any, looks again. */
export function leftChargeMoved() {
  pages.forEach((fn) => fn());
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
 * An order of this tab was paid: it is no longer waited on, nor is a payment with no certain order for one of these items (what was
 * bought, or asked about when the news came). When nothing else is waited on, everything is forgotten; while another payment of the
 * tab is still being checked, or its latest checkout is another one (which may be being charged), the proof and what it waits on stay.
 */
export function orderPaid(orderId: number, variationIds: string[] = []) {
  const rest = waitingList().filter((w) => w.order !== orderId && !(orderUnsure(w) && covers(w, { variationIds, code: null }) === true));
  dropAside(orderId);
  const latest = tabOrder();
  const settled = latest === null || latest === orderId;
  if (!rest.length && settled) return forgetHold();
  writeList(rest);
  if (settled) write(ORDER_KEY, null);
  write(CODE_KEY, null);
}

/** Whether a payment the tab waited on (or its latest checkout) was "Buy now": what it bought then leaves that list, not the cart. */
export function wasBuyNow(orderId: number, variationIds: string[]): boolean {
  const list = waitingList();
  const on = list.find((w) => w.order === orderId) ?? list.find((w) => orderUnsure(w) && covers(w, { variationIds, code: null }) === true);
  const latest = tabCheckout();
  return (on ?? (latest?.order === orderId ? latest : null))?.buyNow === true;
}

/** The email sent with this order, while the tab still waits on it or it is the latest checkout; null when it isn't known. */
export function sentEmail(orderId: number): string | null {
  return [...waitingList(), tabCheckout()].find((w) => w?.order === orderId && w.email)?.email ?? null;
}

/**
 * Keeps the email of the order just paid (null: not known) for a reload of its confirmation, with whose it is. Called before orderPaid,
 * which forgets who that was.
 */
export function rememberPlacedEmail(orderId: number, email: string | null) {
  write(PLACED_KEY, email && JSON.stringify({ order: orderId, email, account: read(OWNER_KEY) }));
}
function placed(): { order: number; email: string; account: string | null } | null {
  try {
    return JSON.parse(read(PLACED_KEY) ?? "null") as ReturnType<typeof placed>;
  } catch {
    return null;
  }
}
/** The email sent with this order when it is the one placed last in this tab, else null. */
export function placedEmail(orderId: number): string | null {
  const last = placed();
  return last?.order === orderId ? last.email : null;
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
  if (was === account) return;
  if (placed()?.account !== account) write(PLACED_KEY, null);
  if (was && !account && waiting()) {
    // signed out (or the session was lost) while a payment of theirs is checked: set aside, sent with nothing, until they're back
    const kept: Record<string, string | null> = {};
    for (const key of KEYS) kept[key] = read(key);
    forgetHold();
    write(PARKED_KEY, JSON.stringify({ account: was, kept }));
  } else if (was !== null) {
    const aside = setAside();
    // a guest's payment still checked stays with the tab when they sign in: their account can't prove it to the server
    const guests = was ? [] : waitingList();
    if (!guests.length) forgetHold();
    if (aside && account) {
      write(PARKED_KEY, null); // someone signed in: what was set aside goes, and comes back only if it is theirs
      if (aside.account === account) {
        const theirs = provenBy(listOf(aside.kept[WAITING_KEY] ?? null), aside.kept[KEY] ?? null);
        if (guests.length) writeList([...theirs, ...guests]);
        else for (const key of KEYS) write(key, aside.kept[key] ?? null);
      }
    }
  }
  write(OWNER_KEY, account);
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

/** The payments set aside when the buyer was signed out (holdAccount). */
const asideList = () => listOf(setAside()?.kept[WAITING_KEY] ?? null);
/** A payment set aside was answered after all (its charge was under way when the buyer was signed out): it is no longer kept there. */
function dropAside(order: number | null) {
  if (order !== null) changeAside((list) => list.filter((w) => w.order !== order));
}
function changeAside(change: (list: WaitingOn[]) => WaitingOn[]) {
  const aside = setAside();
  if (!aside) return;
  const rest = packed(change(asideList()));
  write(PARKED_KEY, rest && JSON.stringify({ ...aside, kept: { ...aside.kept, [WAITING_KEY]: rest } }));
}

/**
 * The items of the payments set aside when the buyer was signed out while they were checked (holdAccount), or null when nothing is
 * set aside. Only the items, never who or which order: whoever uses the tab now is told only that they were signed out.
 */
export function setAsideItems(): string[] | null {
  return setAside() && asideList().flatMap((w) => w.variationIds);
}

/** A /cart/quote or /checkout/intent body (an object, or the JSON of one) with a proof added: this tab's, when it has one, by default. */
export function withHold(body: string | Record<string, unknown>, holdToken = holdProof()): string {
  const fields = typeof body === "string" ? (JSON.parse(body) as Record<string, unknown>) : body;
  return JSON.stringify(holdToken ? { ...fields, holdToken } : fields);
}
