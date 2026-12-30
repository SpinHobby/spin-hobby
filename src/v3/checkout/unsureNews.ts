/*
 * How checkout follows EVERY unsure payment of this browser, whichever tab asked for it, not only the first (the list in ./ownHold.ts).
 * Two sources of news:
 *  - the cart's own quote (POST /cart/quote for what is in the cart): its `paymentChecking` keeps Pay off for this cart, and its
 *    `paymentSettled` is taken when it names an order the tab waits on (cartNews);
 *  - one quote per payment waited on, of that payment's own items (askAbout), asked every 30 seconds while it is waited on: it names
 *    the order when that is known, and the server says how that very payment stands (`aboutOrder`), whatever the cart holds now,
 *    however long ago it was settled and whatever was ordered since (entryNews). An API that doesn't know the question answers for the
 *    buyer's latest checkout about those items, for a day.
 * A quote is GET-like (nothing is saved by asking). Pay stays off for a cart that holds an item of a payment still waited on until
 * its news has come (pendingHere), so a payment that went through is never paid twice because its news was late. When the server has
 * nothing to say about it, that news has not come: the payment stays waited on (`unansweredSince`) and is still asked about. The
 * server's silence can last for good (staff cancelled it unanswered, the charge was never received), so Pay can't stay off until it ends:
 * after ASK_FOR_MS the page says it can't find out, and the buyer may choose to pay again knowing the risk (cantTell).
 * Kept free of side effects so `npm run test:checkout` runs it as it is.
 */
import { covers, orderUnsure, type WaitingOn } from "./ownHold.ts";
import {
  CHECK_ENDED,
  CHECKING_EMPTY,
  CHECKING_HERE,
  checkingNow,
  NOT_PAID,
  NOT_PAID_EMPTY,
  NOT_PAID_UPDATE_FIRST,
  ONE_NOT_PAID,
  outcomeOf,
  REFUNDED,
  UNANSWERED_EMPTY,
  type PaymentNews,
  type SettledPayment,
} from "./paymentSettled.ts";

/**
 * How long the page asks about a payment the server has nothing to say about before it says it can't find out. Longer than a charge
 * the shop received can take to show in its answers: Square's order is made first, and each call to a provider may take 20 seconds.
 */
export const ASK_FOR_MS = 120_000;
/** How often a payment is asked about, and how often once the page has said it can't find out (late news is still taken). */
const ASK_EVERY_MS = 30_000;
const ASK_SELDOM_MS = 300_000;

/** The page has asked long enough: whether this payment went through can't be found out here (one the shop said was paid is known). */
export const cantTell = (on: WaitingOn, now = Date.now()) =>
  !on.taken && on.unansweredSince !== undefined && now - on.unansweredSince >= ASK_FOR_MS;

/** How often the payments waited on are asked about (askAbout). */
export const askEvery = (list: WaitingOn[]) => (list.every((w) => cantTell(w)) ? ASK_SELDOM_MS : ASK_EVERY_MS);

/** What checkout does with news of the tab's unsure payments. */
export interface NewsAction {
  /** It went through: that order's confirmation, as after a normal payment (only what it bought leaves the cart). */
  paid?: SettledPayment;
  /** The payments no longer waited on (their news came). */
  ended: WaitingOn[];
  /** The payment the server has nothing to say about: still waited on, and Pay stays off for its items. */
  unanswered?: WaitingOn;
  /** The payment the server had nothing to say about, and is checking after all. */
  answered?: WaitingOn;
  /** Nothing is waited on any more: an API that never says how a payment ended (the one before round E). */
  endAll?: boolean;
  /** The page's own "unsure" words from here on ("": none), or null to leave them. */
  unsure: string | null;
  /** The pay error from here on ("": none), or null to leave it. */
  payError: string | null;
  /** The sentence to say once ("": none). */
  note: string;
  /** Ask about each payment waited on now (askAbout), since this cart's quote can't say how they ended. */
  askEach?: boolean;
}

/** How a quote about these items and this code relates to the payments waited on: the strongest tie to any of them. */
export function coverage(list: WaitingOn[], about: { variationIds: string[]; code: string | null }): boolean | "code" {
  let best: boolean | "code" = false;
  for (const w of list) {
    const c = covers(w, about);
    if (c === true) return true;
    if (c === "code") best = "code";
  }
  return best;
}

/**
 * A payment waited on holds one of this cart's items and its news has not come yet: Pay stays off for this cart. Its quote then says
 * `paymentChecking` while it is checked; once it is settled, its own quote (askAbout) says how, within moments.
 */
export function pendingHere(list: WaitingOn[], variationIds: string[]): boolean {
  return waitsHere(list, variationIds).length > 0;
}
/** The payments waited on that hold one of this cart's items. */
export const waitsHere = (list: WaitingOn[], variationIds: string[]) =>
  list.filter((w) => covers(w, { variationIds, code: null }) === true);

/** Payments waited on that can be asked about: the ones whose items are known (a marker from before "1" holds none). */
export const askable = (list: WaitingOn[]) => list.filter((w) => w.variationIds.length > 0);

/**
 * The quote that asks about one payment waited on: its own items and nothing else (no code: a code limited in uses would tie the
 * answer to a later checkout of other items with that code). With no order known, the code goes too: it may be all that ties the
 * payment to these items. Where it ships doesn't change the answer; the cart's own is sent. The order itself is named when known.
 */
export function askAbout(on: WaitingOn, where: { country: string; province: string }) {
  return {
    items: [...new Set(on.variationIds)].map((variationId) => ({ variationId, quantity: 1 })),
    shippingMethod: "standard" as const,
    country: where.country,
    province: where.province,
    ...(on.order === null && on.code ? { discountCode: on.code } : {}),
    ...(on.order !== null ? { aboutOrder: on.order } : {}),
  };
}

/** The orders whose news is taken as this payment's (null: any order that went through, see outcomeOf). */
const ordersOf = (on: WaitingOn) => (on.guessed ? [on.order, null] : [on.order]);

/**
 * What the cart's own fresh quote (not still checking) says. News of any payment waited on is taken; the quote's silence about
 * them is not taken as their end, since a cart that holds two of them is told only of the later one: each is asked about instead.
 */
export function cartNews(
  fresh: PaymentNews,
  tab: { list: WaitingOn[]; order: number | null; unsure: string; about: { variationIds: string[]; code: string | null } },
): NewsAction | null {
  const { list, order, unsure } = tab;
  const waits = list.length > 0 || !!unsure;
  const outcome = outcomeOf(
    fresh,
    waits
      ? {
          waiting: true,
          order,
          orders: list.length ? list.flatMap(ordersOf) : [order],
          covers: list.length ? coverage(list, tab.about) : true,
        }
      : { waiting: false, order },
  );
  if (!outcome) return null;
  switch (outcome.kind) {
    case "paid":
      return { paid: outcome.payment, ended: [], unsure: null, payError: null, note: "" };
    case "unpaid":
      return { ended: list.filter((w) => w.order === fresh.paymentSettled!.orderId), unsure: "", payError: "", note: NOT_PAID };
    case "elsewhere":
      // nothing said of the payments waited on: their wait and proof stay, and this cart is no longer held up by the 504's words
      return { ended: [], unsure: "", payError: null, note: "" };
    case "unknown":
      return { ended: [], endAll: true, unsure: "", payError: unsure, note: "" };
    case "ended": {
      // a payment that can't be asked about (a marker from before, or no marker at all) ends here, as it always did
      const silent = list.filter((w) => w.variationIds.length === 0);
      if (askable(list).length) return { ended: silent, unsure: "", payError: null, note: "", askEach: true };
      return { ended: silent, endAll: !list.length, unsure: "", payError: "", note: CHECK_ENDED };
    }
  }
}

/**
 * The server's word on the very order waited on, put as the news a quote gives by itself. When the order is only a guess (the payment
 * being checked may be another device's), it is taken only for "it went through", which is true of that order whichever was meant.
 */
function newsOf(fresh: PaymentNews, on: WaitingOn): PaymentNews {
  const named = fresh.aboutOrder;
  if (!named || named.orderId !== on.order || (on.guessed && named.state !== "paid")) return fresh;
  if (named.state === "checking") return { paymentChecking: fresh.paymentChecking ?? CHECKING_HERE, paymentSettled: null };
  const { state, ...order } = named;
  return { paymentChecking: null, paymentSettled: { ...order, paid: state === "paid" } };
}

/** What one payment's own quote (askAbout) says about it, or null while there is nothing new. */
export function entryNews(answer: PaymentNews, on: WaitingOn): NewsAction | null {
  const fresh = newsOf(answer, on);
  if (fresh.paymentChecking && on.unansweredSince !== undefined) return { ended: [], answered: on, unsure: null, payError: null, note: "" };
  const outcome = outcomeOf(fresh, { waiting: true, order: on.order, orders: ordersOf(on), covers: true });
  if (!outcome) return null;
  switch (outcome.kind) {
    case "paid":
      return { paid: outcome.payment, ended: [], unsure: null, payError: null, note: "" };
    case "unpaid":
      return { ended: [on], unsure: "", payError: "", note: fresh.paymentSettled?.status === "refunded" ? REFUNDED : NOT_PAID };
    case "unknown":
      return { ended: [], endAll: true, unsure: "", payError: null, note: "" };
    default:
      // its order isn't known for certain (it may have been made elsewhere): the latest one for these items took nothing, but whether
      // that is the one waited on can't be told, so the wait ends without claiming it
      if (orderUnsure(on) && fresh.paymentSettled) return { ended: [on], unsure: "", payError: "", note: CHECK_ENDED };
      // the server doesn't say how it ended (or a later checkout of these items answers instead): neither is claimed
      return on.unansweredSince !== undefined ? null : { ended: [], unanswered: on, unsure: "", payError: "", note: "" };
  }
}

/**
 * Whether the page is in its checking state, and why: the server's quote says a payment of the buyer's for this cart is checked, a
 * payment just answered 504 PAYMENT_UNCONFIRMED (`unsure`), a payment waited on holds an item of this cart (pendingHere), or the
 * buyer was signed out while one for an item of this cart was checked (`setAside`, ./ownHold.ts). While it is, Pay is off, and
 * the page asks again by itself (`asksAgain`: every 30 seconds, seldom once it can't tell), also after a request failed; signed out,
 * there is nothing it may ask until they sign in again, so it doesn't say it updates by itself.
 */
export function checkingState(
  quote: PaymentNews | null | undefined,
  unsure: string,
  list: WaitingOn[],
  cartIds: string[],
  setAside: string[] | null,
): { checking: boolean; signedOut: boolean; asksAgain: number | false } {
  const signedOut = !!setAside && cartIds.some((v) => setAside.includes(v));
  const checking = checkingNow(quote, unsure) || pendingHere(list, cartIds) || signedOut;
  const every = checkingNow(quote, unsure) ? ASK_EVERY_MS : askEvery(waitsHere(list, cartIds));
  return { checking, signedOut, asksAgain: checking && !signedOut ? every : false };
}

/** Of the payments waited on that hold an item of this cart, none is still being checked: how they ended can't be found out here. */
export function unansweredHere(list: WaitingOn[], variationIds: string[]): boolean {
  const here = waitsHere(list, variationIds);
  return here.length > 0 && here.every((w) => cantTell(w));
}

/** What the empty cart says of the payments still waited on ("": there are none). */
export function emptyCartWords(list: WaitingOn[]): string {
  if (!list.length) return "";
  return list.every((w) => cantTell(w)) ? UNANSWERED_EMPTY : CHECKING_EMPTY;
}

/** What stands between the cart and paying for it: nothing, a change to take in first ("Update my cart"), or no items or no price. */
export type CartStanding = "payable" | "changed" | "unpayable";
/** The sentence said once (NewsAction.note), in words that hold for the other payments still waited on and for the cart as it is now. */
export function noteWords(note: string, list: WaitingOn[], cart: CartStanding): string {
  if (note !== NOT_PAID) return note;
  if (list.length) return ONE_NOT_PAID;
  return { payable: NOT_PAID, changed: NOT_PAID_UPDATE_FIRST, unpayable: NOT_PAID_EMPTY }[cart];
}

/**
 * What is left in the cart after a late payment went through, counted in lines: the ones whose own payment is still being checked
 * or was never answered (a payment still waited on holds them, so they may be paid already and are not called unpaid), and the ones
 * not paid yet.
 */
export function leftInCart(left: { variationId: string; quantity: number }[], list: WaitingOn[]): { checking: number; unpaid: number } {
  const kept = left.filter((l) => l.quantity > 0);
  const checking = kept.filter((l) => pendingHere(list, [l.variationId])).length;
  return { checking, unpaid: kept.length - checking };
}
