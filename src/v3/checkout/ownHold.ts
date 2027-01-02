/*
 * The proof that this browser's unfinished checkout is the shopper's own (the server's orders/own-hold.ts). POST /checkout/intent
 * answers with a `holdToken`; it is sent back with every POST /cart/quote and POST /checkout/intent of this tab, so a checkout the
 * shopper left unpaid (the PayPal window closed, a 3-D Secure step abandoned, a payment that failed in the browser) never holds
 * its last unit or its single-use code against them, and a payment of theirs that is still being checked is never charged twice.
 * A token the server doesn't know proves nothing, so nothing breaks if it is lost or stale.
 *
 * Kept with it, for the tab only (sessionStorage, so a reload keeps them):
 *  - the tab's latest checkout (its order and what it held), so a payment whose answer never came back is recognised as theirs once it
 *    is recorded, and a payment of other items (another device of the account) is never taken for it;
 *  - the email sent with the order placed last, so a confirmation names the address its receipt went to even if the form was changed;
 *  - the discount code applied, so a reload keeps it (the server still decides whether it applies);
 *  - who was signed in when they were kept: when the account changes, they are forgotten.
 *
 * Shared by every tab of the browser, and kept when a tab is closed (localStorage), since the tabs share the cart too:
 *  - every payment of its own the browser waits on, each with its order, what it held, the email sent with it, its proof and whose it
 *    is: a charge from the moment it is asked for until its answer comes (so leaving the page, closing the tab, a dropped connection or
 *    a change of account can't lose it), and one a quote said `paymentChecking` about. A second one, for other items, is kept beside the
 *    first, and each is forgotten when it is settled, in whichever tab that is heard first (onWaitsChange tells the others). One the
 *    server has nothing to say about (staff cancelled it unanswered, the charge never reached the shop) is kept too, with since when
 *    (`unansweredSince`): it may still go through. One older than WAIT_KEPT_MS goes when the list is next read;
 *  - whose each is, so nobody is shown another person's payment: a buyer signed out (or whose session was lost) while a payment of
 *    theirs is checked has it set aside, sent nowhere, so the page can say so and keep Pay off for those items; signing in again as them
 *    takes it back, anyone else drops it. A guest who signs in while a payment is checked keeps the wait and its proof, since their
 *    account can't prove that payment to the server.
 * What the tab keeps is forgotten once the order is paid, or when the cart is emptied while nothing is waiting, except the order placed
 * last and its email: a reload of its confirmation needs them, until the next order or a change of account.
 */

const KEY = "spin.checkoutHold";
const ORDER_KEY = "spin.checkoutOrder";
/** The payments waited on, for every tab. */
const WAITING_KEY = "spinhobby-checkout-waiting";
/** Where one tab kept them by itself before the tabs shared them (adoptTabWaits). */
const TAB_WAITING_KEY = "spin.checkoutWaiting";
/** The orders this tab itself asked a payment for. */
const CHARGED_KEY = "spin.checkoutCharged";
const CODE_KEY = "spin.checkoutCode";
const OWNER_KEY = "spin.checkoutFor";
const PLACED_KEY = "spin.checkoutPlaced";
/** The tokens of items the shop keeps for this shopper (storefront/keptItem.ts), newest first: the tab's, whoever signs in or out. */
const KEPT_KEY = "spin.keptItems";
/** The most the server reads of them. */
const KEPT_MAX = 10;
const KEYS = [KEY, ORDER_KEY, CHARGED_KEY, CODE_KEY, OWNER_KEY];
/**
 * How long a payment is waited on at most. The shop's check settles one in minutes and emails the buyer how it ended, and the server
 * tells of it for a day (SETTLED_SHOWN_MINUTES): after that a leftover wait would only keep Pay off for nothing.
 */
export const WAIT_KEPT_MS = 24 * 60 * 60_000;
const SHAPE = /^[A-Za-z0-9_-]{43}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** What this page remembers when the browser's storage is blocked or full. */
const memory = new Map<string, string>();
const storageOf = (key: string) => (key === WAITING_KEY ? localStorage : sessionStorage);

function read(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return storageOf(key).getItem(key);
  } catch {
    return null; // storage blocked: only what this page remembers
  }
}
function write(key: string, value: string | null) {
  memory.delete(key);
  try {
    if (value === null) storageOf(key).removeItem(key);
    else storageOf(key).setItem(key, value);
  } catch {
    if (value !== null) memory.set(key, value); // private mode or storage full: kept in memory for this page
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

/** The order was paid, or the cart emptied with nothing waiting, or the account changed: what the tab kept goes, not the shared waits. */
export function forgetHold() {
  for (const key of KEYS) write(key, null);
}

/** What a checkout held: its items and code, and whether it was "Buy now" (one item apart from the cart) rather than the cart. */
export interface Held {
  variationIds: string[];
  code: string | null;
  buyNow?: true;
}
/** An unsure payment this browser waits on: its order when known, and what that checkout held. */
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

/** A payment waited on as the tabs share it: always with its proof, whose it is ("" for a guest) and since when (ms) it is waited on. */
interface SharedWait extends WaitingOn {
  account: string;
  since: number;
}
function sharedOf(kept: string | null, keptMs = WAIT_KEPT_MS): SharedWait[] {
  try {
    const list: unknown = JSON.parse(kept ?? "[]");
    if (!Array.isArray(list)) return [];
    return (list as (Partial<SharedWait> | null)[])
      .map((w) => ({
        ...entry(w),
        account: typeof w?.account === "string" ? w.account : "",
        since: typeof w?.since === "number" ? w.since : 0,
      }))
      .filter((w) => Date.now() - w.since < keptMs);
  } catch {
    return [];
  }
}
/** The waits still within their day. One past it leaves the storage here too: it names a buyer, and nothing else may rewrite the list. */
function shared(): SharedWait[] {
  const kept = read(WAITING_KEY);
  const list = sharedOf(kept);
  if (list.length < sharedOf(kept, Infinity).length) write(WAITING_KEY, list.length ? JSON.stringify(list) : null);
  return list;
}
/**
 * The waits this page ended. Another tab that saves the list at the same moment may not have seen that yet and puts one back, which nobody
 * would end again: onWaitsChange takes it out. The same order asked for again later is a wait of its own (its `since` differs).
 */
const endedHere = new Set<string>();
const waitId = (w: SharedWait) => `${w.order} ${w.since}`;
/** Changes what is saved at this moment, by whichever tab, for every tab. */
function changeShared(change: (list: SharedWait[]) => SharedWait[]) {
  const before = shared();
  const list = change(before);
  const kept = new Set(list.map(waitId));
  for (const w of before) if (!kept.has(waitId(w))) endedHere.add(waitId(w));
  write(WAITING_KEY, list.length ? JSON.stringify(list) : null);
}
/** It is of whoever is signed in now (or of the guest). */
const isOurs = (w: SharedWait) => w.account === (read(OWNER_KEY) ?? "");
/** For the tab: without whose it is, and with its own proof only when the tab's token isn't the one that proves it. */
function forTab({ account: _account, since: _since, holdToken, ...on }: SharedWait): WaitingOn {
  return holdToken && holdToken !== holdProof() ? { ...on, holdToken } : on;
}

/** Every unsure payment this browser waits on, the earliest first (empty when none). */
export function waitingList(): WaitingOn[] {
  return shared().filter(isOurs).map(forTab);
}

/** The waits one tab kept by itself, before the tabs shared them, join the shared ones, so a checkout open meanwhile loses none. */
function adoptTabWaits(account: string) {
  const kept = read(TAB_WAITING_KEY);
  if (kept === null) return;
  write(TAB_WAITING_KEY, null);
  const holdToken = holdProof() ?? undefined;
  let list: WaitingOn[];
  try {
    list = [JSON.parse(kept) as unknown].flat().map(entry);
  } catch {
    list = [{ ...ANYTHING }];
  }
  changeShared((waits) => [
    ...waits,
    ...list.filter((on) => !waits.some((w) => sameWait(w, on))).map((on) => ({ holdToken, ...on, account, since: Date.now() })),
  ]);
}

/** The same payment waited on: by its order, or by its items when no order is known. */
export const sameWait = (a: WaitingOn, b: WaitingOn) =>
  a.order === b.order && (a.order !== null || a.variationIds.join() === b.variationIds.join());

/**
 * This tab asks for a payment, or one had no certain answer: every tab waits for the shop's word, and its proof is kept until then.
 * A payment already waited on keeps what was first kept for it; another one (a second unsure payment, for other items) is added beside
 * it. With no order known (a quote said `paymentChecking` before the tab knew its order), it is added only when no payment already
 * waited on holds one of these items or this code.
 */
export function markWaiting(on: WaitingOn) {
  const list = waitingList();
  const known = list.some((w) => (on.order === null ? covers(w, on) !== false : w.order === on.order));
  if (known) return;
  const holdToken = holdProof() ?? undefined;
  changeShared((waits) => [...waits, { holdToken, ...entry(on), account: read(OWNER_KEY) ?? "", since: Date.now() }]);
  if (on.order !== null) write(CHARGED_KEY, JSON.stringify([...chargedOrders(), on.order]));
}
function chargedOrders(): unknown[] {
  try {
    const kept: unknown = JSON.parse(read(CHARGED_KEY) ?? "[]");
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}
/** This tab itself asked for the payment of this order (another tab of the browser may have). */
export const chargedHere = (orderId: number) => chargedOrders().includes(orderId);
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
  if (!on) return changeShared((list) => list.filter((w) => !isOurs(w)));
  changeShared((list) => list.filter((w) => !sameWait(w, on)));
  if (on.order !== null && on.order === tabOrder()) write(ORDER_KEY, null);
}
/**
 * This payment no longer holds anything up: it was refused for certain, or the buyer chose to pay again without knowing. Its order
 * stays the tab's latest checkout, so news that it was paid after all is still taken as the tab's own.
 */
export function letGo(on: WaitingOn) {
  changeShared((list) => list.filter((w) => !sameWait(w, on)));
}
/**
 * The buyer goes on here with the items of a payment that another tab asked for: its checkout becomes this tab's latest when it has none,
 * so it doesn't hold those items against them, and news that it was paid after all is taken here too.
 */
export function takeOver({ order, holdToken, variationIds, code, buyNow, email }: WaitingOn) {
  if (tabOrder() === null) keepHold(holdToken, order, { variationIds, code, buyNow, email });
}
/** The server has nothing to say about this payment: it stays waited on, since it may still go through. */
export function markUnanswered(on: WaitingOn, now = Date.now()) {
  changeShared((list) => list.map((w) => (sameWait(w, on) ? { ...w, unansweredSince: now } : w)));
}
/** The server is checking this payment after all. */
export function markAnswered(on: WaitingOn) {
  changeShared((list) => list.map((w) => (sameWait(w, on) ? { ...w, unansweredSince: undefined } : w)));
}
/**
 * What this order bought is being taken out of the cart now. False when that was done already, or its news came another way first: the
 * units are then left alone, since any in the cart by now are for another order.
 */
export function markTaken(order: number): boolean {
  if (!shared().some((w) => w.order === order && !w.taken)) return false;
  const mark = <W extends WaitingOn>(w: W): W => (w.order === order ? { ...w, taken: true } : w);
  changeShared((list) => list.map(mark));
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
/**
 * Calls `fn` when another tab changed the payments waited on, or this page was brought back whole by the Back button, with the ones that
 * tab stopped waiting on, each with its proof. Returns how to stop.
 */
export function onWaitsChange(fn: (ended: WaitingOn[]) => void) {
  const changed = (e: StorageEvent) => {
    if (e.key !== null && e.key !== WAITING_KEY) return;
    memory.delete(WAITING_KEY); // the latest change wins
    if (shared().some((w) => endedHere.has(waitId(w)))) changeShared((list) => list.filter((w) => !endedHere.has(waitId(w))));
    const now = shared();
    fn(sharedOf(e.oldValue).filter((w) => isOurs(w) && !now.some((n) => sameWait(n, w))));
  };
  const back = (e: PageTransitionEvent) => e.persisted && fn([]);
  window.addEventListener("storage", changed);
  window.addEventListener("pageshow", back);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener("pageshow", back);
  };
}
/** This browser is waiting on an unsure payment of the shopper's own. */
export function waiting(): boolean {
  return waitingList().length > 0;
}

/** The earliest payment this browser waits on, or null (waitingList has them all). A marker from before ("1") waits on anything. */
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
 * bought, or asked about when the news came). When nothing else is waited on, everything is forgotten; while another payment is still
 * being checked, what is waited on stays, each with its own proof. The tab's proof goes with the order it paid for, or the shop would
 * take a later purchase of the same items for that order; it stays only for a latest checkout that is another one and not waited on
 * (left unpaid, or about to be charged).
 */
export function orderPaid(orderId: number, variationIds: string[] = []) {
  const same = (w: SharedWait) => isOurs(w) && orderUnsure(w) && covers(w, { variationIds, code: null }) === true;
  changeShared((list) => list.filter((w) => w.order !== orderId && !same(w)));
  const latest = tabOrder();
  const settled = latest === null || latest === orderId;
  if (!waiting() && settled) return forgetHold();
  if (settled || waitingList().some((w) => w.order === latest)) for (const key of [KEY, ORDER_KEY]) write(key, null);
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
 * else is forgotten first. A payment waited on for someone signed out stays set aside until they are back, or someone else signs in.
 */
export function holdAccount(account: string) {
  const was = read(OWNER_KEY);
  adoptTabWaits(was ?? account);
  const guests = shared().some((w) => !w.account);
  // a guest's payment still checked becomes theirs when they sign in: their account can't prove it to the server, its own proof does
  if (account && shared().some((w) => w.account !== account))
    changeShared((list) => list.filter((w) => !w.account || w.account === account).map((w) => ({ ...w, account })));
  if (was === account) return;
  if (placed()?.account !== account) write(PLACED_KEY, null);
  if (was || (was === "" && !guests)) forgetHold();
  write(OWNER_KEY, account);
}

/**
 * The items of the payments set aside when the buyer was signed out while they were checked (holdAccount), or null when nothing is
 * set aside. Only the items, never who or which order: whoever uses the browser now is told only that they were signed out.
 */
export function setAsideItems(): string[] | null {
  const aside = shared().filter((w) => !isOurs(w));
  return aside.length ? aside.flatMap((w) => w.variationIds) : null;
}

/** The proof to send about these items: the one of a payment waited on for one of them, whichever tab asked for it, else this tab's. */
export function proofFor(variationIds: string[]): string | null {
  const on = waitingList().find((w) => covers(w, { variationIds, code: null }) === true);
  return on?.holdToken ?? holdProof();
}

/** The tokens of the items kept for this tab's shopper. */
export function keptTokens(): string[] {
  return (read(KEPT_KEY) ?? "").split(" ").filter((t) => SHAPE.test(t));
}
export function addKeptToken(token: string) {
  if (SHAPE.test(token)) write(KEPT_KEY, [token, ...keptTokens().filter((t) => t !== token)].slice(0, KEPT_MAX).join(" "));
}

/** A /cart/quote or /checkout/intent body (an object, or the JSON of one) with a proof added (this tab's, when it has one, by default), and the
 * tokens of items kept for this shopper. */
export function withHold(body: string | Record<string, unknown>, holdToken = holdProof()): string {
  const fields = typeof body === "string" ? (JSON.parse(body) as Record<string, unknown>) : body;
  const itemHolds = keptTokens();
  return JSON.stringify({ ...fields, ...(holdToken ? { holdToken } : {}), ...(itemHolds.length ? { itemHolds } : {}) });
}
