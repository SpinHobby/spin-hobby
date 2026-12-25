// Tests for src/v3/checkout/paymentSettled.ts (what checkout does once an unsure payment of this tab is settled), the rules in
// quoteChanges.ts that start the "still checking" state at once, and what src/v3/checkout/ownHold.ts keeps for the tab around it.
// Run with `npm run test:checkout` (Node's own test runner, reading the TypeScript as it is).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
const storage = (map) => ({
  getItem: (k) => (map.has(k) ? map.get(k) : null),
  setItem: (k, v) => map.set(k, String(v)),
  removeItem: (k) => map.delete(k),
});
globalThis.sessionStorage = storage(store); // the tab's own
const browser = new Map();
globalThis.localStorage = storage(browser); // every tab's
const {
  afterOutcome,
  afterPurchase,
  CHECK_ENDED,
  CHECKING_EMPTY,
  checkingNow,
  checksItemsFirst,
  eitherWay,
  NOT_PAID,
  NOT_PAID_EMPTY,
  NOT_PAID_UPDATE_FIRST,
  ONE_NOT_PAID,
  outcomeOf,
  REFUNDED,
  UNANSWERED_EMPTY,
} = await import("../src/v3/checkout/paymentSettled.ts");
const { declinedBy, noCertainAnswer, refusedForCertain, totalsMovedBy, unconfirmedBy } = await import("../src/v3/checkout/quoteChanges.ts");
const hold = await import("../src/v3/checkout/ownHold.ts");
const news = await import("../src/v3/checkout/unsureNews.ts");
const TOKEN = "t".repeat(43);
/** What a tab waits on: order 149's unit and code. */
const ON = { order: 149, variationIds: ["v1"], code: "ONCE1" };

const paid = { orderId: 149, paid: true, status: "paid", items: [{ variationId: "v1", quantity: 1 }] };
const unpaid = { orderId: 149, paid: false, status: "cancelled", items: [{ variationId: "v1", quantity: 1 }] };
const waitingTab = { waiting: true, order: 149 };

test("still checking: nothing to say yet", () => {
  assert.equal(outcomeOf({ paymentChecking: "We're still checking…", paymentSettled: null }, waitingTab), null);
});

test("it went through: the tab that waited, or whose own checkout it was, ends where a payment ends", () => {
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: paid }, waitingTab), { kind: "paid", payment: paid });
  // a payment whose answer never reached the tab at all: not waiting, but it is the tab's own latest checkout
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: paid }, { waiting: false, order: 149 }), {
    kind: "paid",
    payment: paid,
  });
  // the account's earlier order the payment check recorded, in a tab that knows nothing of it: the page is left as it is
  assert.equal(outcomeOf({ paymentChecking: null, paymentSettled: paid }, { waiting: false, order: 150 }), null);
  assert.equal(outcomeOf({ paymentChecking: null, paymentSettled: paid }, { waiting: false, order: null }), null);
});

test("it didn't go through: said once, and only to a tab that was waiting", () => {
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: unpaid }, waitingTab), { kind: "unpaid" });
  // a card simply declined was told so by its own answer
  assert.equal(outcomeOf({ paymentChecking: null, paymentSettled: unpaid }, { waiting: false, order: 149 }), null);
});

test("the check ended without the server saying how: neither 'paid' nor 'not charged' is claimed", () => {
  // this API, the order let go by its hold while the charge was unsure
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: null }, waitingTab), { kind: "ended" });
  // round E's API: paymentChecking, but no paymentSettled
  assert.deepEqual(outcomeOf({ paymentChecking: null }, waitingTab), { kind: "ended" });
  // the API before round E sends neither: the page keeps what the payment answer told it
  assert.deepEqual(outcomeOf({}, waitingTab), { kind: "unknown" });
  // nothing waiting: an ordinary quote, from any API
  for (const fresh of [{}, { paymentChecking: null }, { paymentChecking: null, paymentSettled: null }])
    assert.equal(outcomeOf(fresh, { waiting: false, order: null }), null);
});

test("a paid order takes only what it bought out of the cart", () => {
  const cart = [
    { variationId: "v1", quantity: 1 },
    { variationId: "v2", quantity: 3 },
  ];
  assert.deepEqual(afterPurchase(cart, [{ variationId: "v1", quantity: 1 }]), [
    { variationId: "v1", quantity: 0 },
    { variationId: "v2", quantity: 3 },
  ]);
  assert.deepEqual(afterPurchase(cart, [{ variationId: "v2", quantity: 2 }]), [
    { variationId: "v1", quantity: 1 },
    { variationId: "v2", quantity: 1 },
  ]);
  assert.deepEqual(afterPurchase(cart, [{ variationId: "v2", quantity: 9 }]), [
    { variationId: "v1", quantity: 1 },
    { variationId: "v2", quantity: 0 },
  ]);
});

// The API's answers at payment as src/lib/api.ts throws them.
const refusal = (status, code, message = "refused") =>
  Object.assign(new Error(message), { status, payload: { success: false, error: message, code } });

test("PAYMENT_UNCONFIRMED starts the 'still checking' state at once, from any pay path", () => {
  // /square/payments, /paypal/capture, /checkout/test-payment or /checkout/intent
  assert.equal(unconfirmedBy(refusal(504, "PAYMENT_UNCONFIRMED", "We couldn't confirm your payment in time.")), true);
  for (const other of [refusal(402, "PAYMENT_DECLINED"), refusal(409, "ORDER_EXPIRED"), refusal(504), new Error("closed"), null, undefined])
    assert.equal(unconfirmedBy(other), false);
});

test("a payment with no certain answer asks for the totals again, so the server can say it is being checked", () => {
  // the request never came back, or the provider answered with a server error (a Square 503 comes through as a 502)
  assert.equal(noCertainAnswer(Object.assign(new Error("Can't reach the shop server."), { status: 0 })), true);
  assert.equal(noCertainAnswer(refusal(502, undefined, "Square is unavailable.")), true);
  assert.equal(noCertainAnswer(refusal(504, "PAYMENT_UNCONFIRMED")), true);
  // a certain answer: the card was declined, the details were wrong, the item sold (totalsMovedBy asks again for that one)
  assert.equal(noCertainAnswer(refusal(402, "PAYMENT_DECLINED")), false);
  assert.equal(noCertainAnswer(refusal(400)), false);
  assert.equal(noCertainAnswer(refusal(409, "ORDER_EXPIRED")), false);
  assert.equal(totalsMovedBy(refusal(409, "ORDER_EXPIRED")), true);
  // a wallet sheet closed, nothing thrown
  assert.equal(noCertainAnswer(new Error("closed")), false);
  assert.equal(noCertainAnswer(null), false);
});

test("a charge is over only when its refusal says that no money moved: anything else may have gone through", () => {
  for (const certain of [
    refusal(402, "PAYMENT_DECLINED"),
    refusal(409, "ORDER_EXPIRED"),
    refusal(409, "DISCOUNT_USED_UP"),
    refusal(400),
    refusal(404),
    refusal(429),
  ])
    assert.equal(refusedForCertain(certain), true);
  for (const open of [
    refusal(0), // the connection dropped
    refusal(500),
    refusal(502),
    refusal(408), // something between the browser and the shop gave up waiting
    refusal(504, "PAYMENT_UNCONFIRMED"),
    refusal(402, undefined, "Square did not complete this payment."), // it may still complete
    refusal(409, undefined, "This order can no longer be captured."), // it may be paid already
    new Error("closed"),
    null, // an answer cut off halfway
  ])
    assert.equal(refusedForCertain(open), false);
  assert.equal(declinedBy(refusal(402, "PAYMENT_DECLINED")), true);
  assert.equal(declinedBy(refusal(409, "ORDER_EXPIRED")), false);
  assert.equal(declinedBy(null), false);
});

/** The payments waited on as the browser keeps them: each order with its proof. */
const saved = () => JSON.parse(browser.get("spinhobby-checkout-waiting")).map((w) => [w.order, w.holdToken]);

beforeEach(() => {
  store.clear();
  browser.clear();
  hold.forgetHold();
  // what a sign-out set aside goes only when someone else signs in (ownHold.ts holdAccount): so each test starts with nothing
  hold.holdAccount("");
  hold.holdAccount("nobody@spinhobby.test");
  hold.forgetHold();
});

test("emptying the cart while the tab's payment is being checked keeps the proof; once settled, emptying forgets it", () => {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 149);
  hold.markWaiting(ON);
  assert.equal(hold.cartEmptied(), false);
  assert.equal(hold.holdProof(), TOKEN);
  assert.equal(hold.tabOrder(), 149);
  // a reload, or another tab, still knows it is waiting
  assert.deepEqual(saved(), [[ON.order, TOKEN]]);
  hold.stopWaiting();
  assert.equal(hold.cartEmptied(), true);
  assert.equal(hold.holdProof(), null);
  assert.equal(hold.tabOrder(), null);
  assert.equal(hold.waiting(), false);
});

test("a change of account forgets what the tab kept: signing out, or someone else signing in", () => {
  for (const [before, after] of [
    ["hana@spinhobby.test", ""],
    ["hana@spinhobby.test", "kenji@spinhobby.test"],
    ["", "kenji@spinhobby.test"],
  ]) {
    hold.forgetHold();
    hold.holdAccount(before);
    hold.keepHold(TOKEN, 150);
    if (before) hold.markWaiting(ON); // a guest's own wait stays with the tab (below)
    hold.rememberCode("ONCE1");
    hold.holdAccount(before); // the same person, every render: nothing changes
    assert.equal(hold.holdProof(), TOKEN);
    hold.holdAccount(after);
    assert.equal(hold.holdProof(), null, `${before} -> ${after}`);
    assert.equal(hold.tabOrder(), null);
    assert.equal(hold.waiting(), false);
    assert.equal(hold.rememberedCode(), "");
    assert.equal(hold.withHold({ items: [] }), '{"items":[]}');
  }
});

test("the applied code is kept for the tab across a reload, and forgotten with the token", () => {
  hold.holdAccount("");
  hold.rememberCode(" ONCE1 ");
  assert.equal(store.get("spin.checkoutCode"), "ONCE1");
  assert.equal(hold.rememberedCode(), "ONCE1");
  hold.rememberCode(""); // removed, or the server said it no longer applies
  assert.equal(hold.rememberedCode(), "");
  hold.rememberCode("ONCE1");
  hold.forgetHold(); // paid
  assert.equal(hold.rememberedCode(), "");
  hold.rememberCode("ONCE1");
  assert.equal(hold.cartEmptied(), true); // emptied, nothing waiting
  assert.equal(hold.rememberedCode(), "");
});

test("with storage blocked, the page still remembers for itself", () => {
  const { sessionStorage, localStorage } = globalThis;
  globalThis.localStorage = globalThis.sessionStorage = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  try {
    hold.keepHold(TOKEN, 151);
    hold.markWaiting(ON);
    assert.equal(hold.holdProof(), TOKEN);
    assert.equal(hold.waiting(), true);
    assert.equal(hold.cartEmptied(), false);
    hold.forgetHold();
    assert.equal(hold.holdProof(), null);
  } finally {
    Object.assign(globalThis, { sessionStorage, localStorage });
  }
});

test("only news of the tab's own order counts: an older order of the buyer never answers for the one it waits on", () => {
  const older = { ...unpaid, orderId: 120 };
  const olderPaid = { ...paid, orderId: 120 };
  // waiting on 149, the quote names an older declined or paid order: not news about 149, so nothing is claimed either way
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: older }, waitingTab), { kind: "ended" });
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: olderPaid }, waitingTab), { kind: "ended" });
  // waiting with no order known (the account's payment, checked on another device): only "it went through" is taken
  const unknownOrder = { waiting: true, order: null };
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: paid }, unknownOrder), { kind: "paid", payment: paid });
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: unpaid }, unknownOrder), { kind: "ended" });
});

test("a quote of other items says nothing about the payment the tab waits on", () => {
  const other = { variationIds: ["v9"], code: null };
  assert.equal(hold.covers(ON, other), false);
  assert.equal(hold.covers(ON, { variationIds: ["v9", "v1"], code: null }), true);
  assert.equal(hold.covers(ON, { variationIds: ["v9"], code: "once1" }), "code");
  assert.equal(hold.covers(ON, { variationIds: ["v9", "v1"], code: "once1" }), true);
  assert.equal(hold.covers({ order: null, variationIds: [], code: null }, other), true);
  // nothing in that quote: no "we're no longer checking", no "didn't go through", only "not about it"
  const elsewhere = { kind: "elsewhere" };
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: null }, { ...waitingTab, covers: false }), elsewhere);
  assert.deepEqual(outcomeOf({ paymentChecking: null }, { ...waitingTab, covers: false }), elsewhere);
  // news of the order the tab waits on is taken whatever the cart holds (the server sends it only for an order the quote is about):
  // round F said "elsewhere" here, which is how a second unsure payment's news was lost (audit F-1)
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: paid }, { ...waitingTab, covers: false }), {
    kind: "paid",
    payment: paid,
  });
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: unpaid }, { ...waitingTab, covers: false }), { kind: "unpaid" });
});

test("a quote that shares only the code: the server's silence is no news (a reusable code is never answered for)", () => {
  const byCode = { ...waitingTab, covers: "code" };
  // the API's unsure-charge lets other items be bought with a reusable code meanwhile: no "still checking" for that cart, and
  // the payment is not "no longer checked" for it either
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: null }, byCode), { kind: "elsewhere" });
  // still checked for that cart (a limited code): nothing to say yet
  assert.equal(outcomeOf({ paymentChecking: "We're still checking…", paymentSettled: null }, byCode), null);
  // a limited code: the server answers for it, and that answer is taken
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: paid }, byCode), { kind: "paid", payment: paid });
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: unpaid }, byCode), { kind: "unpaid" });
  // an API with neither field behaves as before
  assert.deepEqual(outcomeOf({}, byCode), { kind: "unknown" });
});

test("what checkout does with each outcome: only a settled payment ends the wait, a quote of other items only lets this cart pay", () => {
  const unsure = "We couldn't confirm your payment.";
  assert.deepEqual(afterOutcome({ kind: "elsewhere" }, unsure), { stopWaiting: false, unsure: "", payError: null, note: "" });
  assert.deepEqual(afterOutcome({ kind: "unpaid" }, unsure), { stopWaiting: true, unsure: "", payError: "", note: NOT_PAID });
  assert.deepEqual(afterOutcome({ kind: "ended" }, unsure), { stopWaiting: true, unsure: "", payError: "", note: CHECK_ENDED });
  assert.deepEqual(afterOutcome({ kind: "unknown" }, unsure), { stopWaiting: true, unsure: "", payError: unsure, note: "" });
});

test("a 504 on [v1] with a reusable code, then a cart of [v9] with that code: it can be paid, and the proof and the wait stay", () => {
  // the tab's payment for v1 with PUB answered 504 PAYMENT_UNCONFIRMED (Checkout.tsx refused)
  hold.holdAccount("");
  hold.keepHold(TOKEN, 149);
  const on = { order: 149, variationIds: ["v1"], code: "PUB" };
  hold.markWaiting(on);
  let unsure = "We couldn't confirm your payment.";
  assert.equal(checkingNow({ paymentChecking: "We're still checking…" }, unsure), true);
  // the cart becomes [v9] with PUB: the API (unsure-charge) says nothing of order 149 on it, and would take the payment
  const fresh = { paymentChecking: null, paymentSettled: null };
  const outcome = outcomeOf(fresh, { waiting: true, order: on.order, covers: hold.covers(on, { variationIds: ["v9"], code: "pub" }) });
  assert.deepEqual(outcome, { kind: "elsewhere" });
  const next = afterOutcome(outcome, unsure);
  if (next.stopWaiting) hold.stopWaiting();
  unsure = next.unsure;
  // the pay button follows the server: not checking, so it is on (as after a reload), with no "no longer checking" note
  assert.equal(checkingNow(fresh, unsure), false);
  assert.equal(next.note, "");
  // the proof and what the tab waits on stay, so emptying the cart keeps them and the server can still refuse a second charge
  assert.deepEqual(hold.waitingOn(), on);
  assert.equal(hold.holdProof(), TOKEN);
  assert.equal(hold.cartEmptied(), false);
  // back to [v1]: the server says it is still checked, and paying waits again
  assert.equal(checkingNow({ paymentChecking: "We're still checking…" }, unsure), true);
});

test("what the tab waits on is kept from the first mark, and a payment of other items doesn't forget it", () => {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 149);
  hold.markWaiting(ON);
  // a checkout of another item, meanwhile: its order becomes the tab's latest, the waited-on one stays
  hold.keepHold(TOKEN, 160);
  hold.markWaiting({ order: 160, variationIds: ["v9"], code: null });
  assert.deepEqual(hold.waitingOn(), ON);
  assert.equal(hold.tabOrder(), 160);
  // that other order is paid: the wait stays with its own proof, since 149 is still being checked, and the tab's goes
  hold.orderPaid(160);
  assert.equal(hold.holdProof(), null);
  assert.deepEqual(hold.waitingOn(), { ...ON, holdToken: TOKEN });
  assert.equal(hold.tabOrder(), null);
  assert.equal(hold.cartEmptied(), false);
  // the waited-on order is paid: everything goes
  hold.orderPaid(149);
  assert.equal(hold.holdProof(), null);
  assert.equal(hold.waiting(), false);
  // a marker from before (a reload across the update) waits on anything
  store.set("spin.checkoutWaiting", "1");
  hold.holdAccount("");
  assert.deepEqual(hold.waitingOn(), { order: null, variationIds: [], code: null });
  hold.orderPaid(170);
  assert.equal(hold.waiting(), false);
});

// ---- Round G: every unsure payment of the tab is followed, not only the first (audit F-1), and the checking page never stops asking
// (F-2), the code goes with an emptied cart (F-3), and a buyer signed out while their payment is checked is told so (F-5).

/** What Checkout.tsx does with news (takeNews): the paid order leaves the list (orderPaid), an ended one stops being waited on. */
function take(action, now = Date.now()) {
  if (!action) return action;
  if (action.paid)
    hold.orderPaid(
      action.paid.orderId,
      action.paid.items.map((i) => i.variationId),
    );
  else if (action.endAll) hold.stopWaiting();
  else for (const on of action.ended) hold.stopWaiting(on);
  if (action.unanswered) hold.markUnanswered(action.unanswered, now);
  if (action.answered) hold.markAnswered(action.answered);
  return action;
}
const A = { order: 100, variationIds: ["X"], code: null };
const B = { order: 101, variationIds: ["Y"], code: null };
/** One still waited on once the tab's own proof went with a paid order: with its own. */
const proven = (on) => ({ ...on, holdToken: TOKEN });
const settled = (orderId, isPaid, variationId) => ({
  paymentChecking: null,
  paymentSettled: { orderId, paid: isPaid, status: isPaid ? "paid" : "cancelled", items: [{ variationId, quantity: 1 }] },
});
const STILL = { paymentChecking: "We're still checking…", paymentSettled: null };
const SILENT = { paymentChecking: null, paymentSettled: null };
const about = (...variationIds) => ({ variationIds, code: null });
/** A 504 on [X] (order A), the cart changed to [Y], and a second 504 on [Y] (order B), as Checkout.tsx's refused() marks them. */
function twoUnsure() {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 100);
  hold.markWaiting(A);
  hold.keepHold(TOKEN, 101); // the server reuses the tab's token
  hold.markWaiting(B);
}
const cart = (...ids) => ({ list: hold.waitingList(), order: hold.tabOrder(), unsure: "", about: about(...ids) });

test("a second unsure payment on another cart is waited on beside the first", () => {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 100);
  hold.markWaiting(A);
  hold.keepHold(TOKEN, 101);
  hold.markWaiting(B);
  assert.deepEqual(hold.waitingList(), [A, B]);
  assert.deepEqual(saved(), [
    [A.order, TOKEN],
    [B.order, TOKEN],
  ]);
  assert.equal(hold.tabOrder(), 101);
  assert.deepEqual(hold.waitingOn(), A);
  // marked again (a quote said paymentChecking, a reload): nothing is added twice, and an unknown order already covered isn't added
  hold.markWaiting({ ...B, variationIds: ["Y", "Z"] });
  hold.markWaiting({ order: null, variationIds: ["X"], code: null });
  assert.deepEqual(hold.waitingList(), [A, B]);
});

test("two unsure payments: B paid, on a quote of [Y], leads to B's confirmation and A is still waited on", () => {
  twoUnsure();
  const action = take(news.cartNews(settled(101, true, "Y"), cart("Y")));
  assert.equal(action.paid.orderId, 101);
  // round F's outcome for this quote was "elsewhere": the box went, Pay came on, and B's confirmation never came
  assert.deepEqual(hold.waitingList(), [proven(A)], "A is still checked: its proof stays with it");
  assert.equal(hold.holdProof(), null, "a new checkout of Y isn't taken for B");
  assert.equal(hold.cartEmptied(), false);
  // B's own quote says the same
  hold.markWaiting(B);
  assert.equal(news.entryNews(settled(101, true, "Y"), B).paid.orderId, 101);
});

test("two unsure payments: B not paid gives the one not-paid sentence, and Pay comes on for [Y] only", () => {
  twoUnsure();
  const action = take(news.cartNews(settled(101, false, "Y"), cart("Y")));
  assert.deepEqual(action, { ended: [B], unsure: "", payError: "", note: NOT_PAID });
  assert.deepEqual(hold.waitingList(), [A]);
  // [Y]'s payment is settled: Pay on; [X]'s is still waited on: Pay off for a cart that holds X
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["Y"], null).checking, false);
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["Y", "X"], null).checking, true);
  // the same from B's own quote
  hold.markWaiting(B);
  assert.deepEqual(news.entryNews(settled(101, false, "Y"), B), { ended: [B], unsure: "", payError: "", note: NOT_PAID });
});

test("two unsure payments: A paid while the cart holds [Y] is A's own news, never a confirmation for B's cart otherwise", () => {
  twoUnsure();
  // B still checked: the cart's quote of [Y] says so, and says nothing of A
  assert.equal(news.cartNews(STILL, cart("Y")), null);
  // A's own quote (askAbout: its items, no code) says it went through: the tab's own order, so its confirmation
  assert.deepEqual(news.askAbout(A, { country: "CA", province: "AB" }), {
    items: [{ variationId: "X", quantity: 1 }],
    shippingMethod: "standard",
    country: "CA",
    province: "AB",
    aboutOrder: 100,
  });
  const action = take(news.entryNews(settled(100, true, "X"), A));
  assert.equal(action.paid.orderId, 100);
  assert.deepEqual(afterPurchase([{ variationId: "Y", quantity: 1 }], action.paid.items), [{ variationId: "Y", quantity: 1 }]);
  // B is still waited on: back at checkout, [Y] stays off until its news
  assert.deepEqual(hold.waitingList(), [proven(B)]);
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["Y"], null).checking, true);
  // a paid order that is not the tab's own (another checkout of the account for these items) is never shown as a confirmation
  hold.stopWaiting();
  twoUnsure();
  const other = news.cartNews(settled(120, true, "Y"), cart("Y"));
  assert.equal(other.paid, undefined);
  assert.equal(other.askEach, true, "not taken as the end of B either: B's own quote is asked");
  assert.equal(news.entryNews(settled(120, true, "Y"), B).paid, undefined);
  // and A's news is not lost meanwhile: it is still waited on, and asked about with its own quote
  take(other);
  assert.deepEqual(news.askable(hold.waitingList()), [A, B]);
});

test("A paid while the cart holds [X, Y, Z]: [Y] is still being checked (B), only [Z] is called not paid yet", () => {
  twoUnsure();
  const lines = [
    { variationId: "X", quantity: 1 },
    { variationId: "Y", quantity: 1 },
    { variationId: "Z", quantity: 1 },
  ];
  const action = take(news.entryNews(settled(100, true, "X"), A));
  assert.equal(action.paid.orderId, 100);
  // what finish() counts for the late confirmation, once A is no longer waited on
  const left = afterPurchase(lines, action.paid.items);
  assert.deepEqual(news.leftInCart(left, hold.waitingList()), { checking: 1, unpaid: 1 });
  // the cart held only A's and B's items: nothing is called unpaid
  assert.deepEqual(news.leftInCart(afterPurchase(lines.slice(0, 2), action.paid.items), hold.waitingList()), { checking: 1, unpaid: 0 });
  // B settled meanwhile (not waited on any more): [Y] is then just an unpaid item
  hold.stopWaiting(B);
  assert.deepEqual(news.leftInCart(left, hold.waitingList()), { checking: 0, unpaid: 2 });
  // nothing left: nothing to say
  assert.deepEqual(news.leftInCart([{ variationId: "X", quantity: 0 }], [B]), { checking: 0, unpaid: 0 });
});

test("two unsure payments settled in either order, with the cart holding A's items, B's, both or neither", () => {
  // A paid (its own quote) while B is checked, then B not paid (the cart's quote of [Y])
  twoUnsure();
  take(news.entryNews(settled(100, true, "X"), A));
  assert.deepEqual(hold.waitingList(), [proven(B)]);
  take(news.cartNews(settled(101, false, "Y"), cart("Y")));
  assert.equal(hold.waiting(), false);
  assert.equal(hold.cartEmptied(), true, "nothing waited on: emptying the cart forgets the proof");
  assert.equal(hold.holdProof(), null);

  // B paid first (the cart's quote of [Y]), then A not paid (its own quote)
  twoUnsure();
  take(news.cartNews(settled(101, true, "Y"), cart("Y")));
  assert.deepEqual(hold.waitingList(), [proven(A)]);
  assert.deepEqual(take(news.entryNews(settled(100, false, "X"), A)).note, NOT_PAID);
  assert.equal(hold.waiting(), false);

  // the cart holds both: the server names only the later order (B). B's news is taken; Pay stays off for [X, Y] until A's comes
  twoUnsure();
  const both = take(news.cartNews(settled(101, false, "Y"), cart("X", "Y")));
  assert.deepEqual(both.ended, [B]);
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["X", "Y"], null).checking, true);
  const a = take(news.entryNews(settled(100, true, "X"), A));
  assert.equal(a.paid.orderId, 100, "A went through: its confirmation, and X leaves the cart");
  assert.deepEqual(
    afterPurchase(
      [
        { variationId: "X", quantity: 1 },
        { variationId: "Y", quantity: 1 },
      ],
      a.paid.items,
    ),
    [
      { variationId: "X", quantity: 0 },
      { variationId: "Y", quantity: 1 },
    ],
  );
  assert.equal(hold.waiting(), false);

  // the cart holds neither: the quote of [Z] is about neither ("elsewhere"), Pay is on, and both are asked about on their own
  hold.stopWaiting();
  twoUnsure();
  assert.deepEqual(news.cartNews(SILENT, cart("Z")), { ended: [], unsure: "", payError: null, note: "" });
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["Z"], null).checking, false);
  assert.deepEqual(news.askable(hold.waitingList()), [A, B]);
  assert.equal(news.entryNews(STILL, A), null, "still checked: nothing said");
  // a check that ended without the server saying how: never "went through" or "not charged", and still waited on
  assert.deepEqual(take(news.entryNews(SILENT, B), 5000), { ended: [], unanswered: B, unsure: "", payError: "", note: "" });
  assert.deepEqual(hold.waitingList(), [A, { ...B, unansweredSince: 5000 }]);
  // the cart's own quote's silence is not taken as A's end (a cart of both is told of the later order only): A is asked instead
  assert.deepEqual(news.cartNews(SILENT, cart("X")), { ended: [], unsure: "", payError: null, note: "", askEach: true });
});

test("each order is forgotten when it is settled, and a marker from before still waits on anything", () => {
  twoUnsure();
  hold.stopWaiting(B);
  assert.deepEqual(hold.waitingList(), [A]);
  hold.stopWaiting({ ...B, order: 999 }); // not waited on: nothing changes
  assert.deepEqual(hold.waitingList(), [A]);
  hold.orderPaid(100);
  assert.equal(hold.waiting(), false);
  assert.equal(hold.holdProof(), null, "the last one paid: everything is forgotten");
  store.set("spin.checkoutWaiting", "1");
  hold.holdAccount("");
  assert.deepEqual(hold.waitingList(), [{ order: null, variationIds: [], code: null }]);
  assert.deepEqual(news.askable(hold.waitingList()), [], "nothing to ask about: the cart's quote says how it ended, as before");
  assert.deepEqual(news.cartNews(SILENT, cart("X")), {
    ended: [{ order: null, variationIds: [], code: null }],
    endAll: false,
    unsure: "",
    payError: "",
    note: CHECK_ENDED,
  });
});

test("the checking page asks again every 30 seconds while it is checking for any reason, also after the request failed", () => {
  const before504 = { paymentChecking: null, paymentSettled: null, lines: [] }; // the totals on screen when Pay was pressed
  const words = "We couldn't confirm your payment in time.";
  // the 504's own words, and the one totals request after it failed: the old totals stay, with no paymentChecking in them
  assert.deepEqual(news.checkingState(before504, words, [A], ["X"], null), { checking: true, signedOut: false, asksAgain: 30_000 });
  // the server's field alone, or a payment waited on that holds an item of this cart
  assert.equal(news.checkingState(STILL, "", [], ["X"], null).asksAgain, 30_000);
  assert.equal(news.checkingState(before504, "", [A], ["X"], null).asksAgain, 30_000);
  // nothing checked: nothing asked by itself
  assert.deepEqual(news.checkingState(before504, "", [A], ["Z"], null), { checking: false, signedOut: false, asksAgain: false });
  // an API with neither field (today's production) and nothing unsure: an ordinary cart
  assert.deepEqual(news.checkingState({}, "", [], ["X"], null), { checking: false, signedOut: false, asksAgain: false });
});

test("emptying the cart while waiting drops the code from the page; the new cart goes without it, and the order's news still comes", () => {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 149);
  hold.rememberCode("ONCE1");
  hold.markWaiting(ON);
  // Checkout.tsx: cartEmptied() keeps the proof while waiting, and the applied code goes from the page either way
  assert.equal(hold.cartEmptied(), false);
  hold.rememberCode("");
  assert.equal(hold.rememberedCode(), "");
  assert.deepEqual(hold.waitingOn(), ON, "what the tab waits on keeps the order's own code");
  // the new, unrelated cart [v9] is quoted without the code: not tied to order 149, and payable
  const fresh = news.cartNews(SILENT, { list: hold.waitingList(), order: hold.tabOrder(), unsure: "", about: about("v9") });
  assert.deepEqual(fresh, { ended: [], unsure: "", payError: null, note: "" });
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["v9"], null).checking, false);
  // order 149's news is still recognised, from its own quote
  assert.equal(news.entryNews({ paymentChecking: null, paymentSettled: paid }, hold.waitingOn()).paid.orderId, 149);
});

test("signed out while a payment is checked: told so, Pay stays off for it; the same account back resumes, anyone else sees nothing", () => {
  hold.holdAccount("hana@spinhobby.test");
  hold.keepHold(TOKEN, 150);
  hold.markWaiting({ ...ON, order: 150 });
  // the session is lost (refreshSession failing sets it to null): nothing is sent for that payment any more...
  hold.holdAccount("");
  assert.equal(hold.holdProof(), null);
  assert.equal(hold.waiting(), false);
  assert.equal(hold.withHold({ items: [] }), '{"items":[]}');
  // ...and the page says why Pay is off for that item instead of "no longer checking", with nothing to ask until they sign in
  assert.deepEqual(hold.setAsideItems(), ["v1"]);
  assert.deepEqual(news.checkingState(SILENT, "", hold.waitingList(), ["v1"], hold.setAsideItems()), {
    checking: true,
    signedOut: true,
    asksAgain: false,
  });
  // the next answer proves nothing: Checkout.tsx says nothing of it while something is set aside (no "ended" for that answer)
  assert.equal(hold.waitingList().length, 0);
  // other items can be paid
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["v9"], hold.setAsideItems()).checking, false);
  // signed in again as the same account: the wait continues where it was
  hold.holdAccount("hana@spinhobby.test");
  assert.deepEqual(hold.waitingOn(), { ...ON, order: 150, holdToken: TOKEN });
  assert.equal(hold.setAsideItems(), null);
  // someone else signs in after the sign-out: nothing of it, and it can't come back
  hold.holdAccount("");
  hold.holdAccount("kenji@spinhobby.test");
  assert.equal(hold.setAsideItems(), null);
  assert.equal(hold.waiting(), false);
  assert.equal(hold.holdProof(), null);
  hold.holdAccount("");
  hold.holdAccount("hana@spinhobby.test");
  assert.equal(hold.waiting(), false, "dropped for good once someone else signed in");
  // the buyer's own ways out, besides signing in again: the sign-out alone never turns Pay on for that item, however often the page
  // asks; removing it from the cart lets the rest be paid (there is no "go on without signing in", which would allow a second charge)
  hold.keepHold(TOKEN, 151);
  hold.markWaiting({ ...ON, order: 151 });
  hold.holdAccount("");
  for (let i = 0; i < 3; i++) hold.holdAccount("");
  assert.deepEqual(hold.setAsideItems(), ["v1"]);
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["v1", "v9"], hold.setAsideItems()).checking, true);
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["v9"], hold.setAsideItems()).checking, false);
  assert.equal("dropSetAside" in hold, false);
  // a guest who signs in keeps their tab's wait: their account can't prove that payment
  hold.holdAccount("kenji@spinhobby.test"); // someone else: what was set aside for hana goes
  hold.forgetHold();
  hold.holdAccount("");
  hold.keepHold(TOKEN, 152);
  hold.markWaiting(ON);
  hold.holdAccount("hana@spinhobby.test");
  assert.deepEqual(hold.waitingOn(), ON);
  assert.equal(hold.holdProof(), TOKEN);
  assert.equal(hold.setAsideItems(), null);
});

test("paid after staff cancelled it: the API's afterCancel reaches the confirmation, which then promises no packing", () => {
  // the answer the API gives once a payment arrives on an order staff cancelled while it was unanswered (QuoteService.ownSettled)
  const late = { ...paid, afterCancel: true };
  for (const [action, tab] of [
    [
      news.cartNews(
        { paymentChecking: null, paymentSettled: late },
        { list: [ON], order: 149, unsure: "", about: { variationIds: ["v1"], code: null } },
      ),
    ],
    [news.entryNews({ paymentChecking: null, paymentSettled: late }, ON)],
    // the wait already ended (the page said it was no longer checking), and the tab's own latest checkout is that order
    [null, outcomeOf({ paymentChecking: null, paymentSettled: late }, { waiting: false, order: 149 })],
  ]) {
    const payment = action ? action.paid : tab.payment;
    assert.equal(payment.orderId, 149);
    assert.equal(checksItemsFirst(payment), true);
  }
  // an ordinary late payment, and every answer of an API without the field: the confirmation as before
  assert.equal(checksItemsFirst(paid), false);
  assert.equal(checksItemsFirst(news.entryNews({ paymentChecking: null, paymentSettled: paid }, ON).paid), false);
  assert.equal(checksItemsFirst(undefined), false);
});

// ---- Every state in which a payment of this tab is unanswered or already paid keeps Pay off for its items, and no page claims more
// than is known.

const TOKEN_2 = "u".repeat(43);
const PHONE = 300; // an order of the same account made on another device
/** Since when the server has been silent about a payment the page can no longer tell anything about. */
const askedLongEnough = () => Date.now() - news.ASK_FOR_MS;
const hasPayOff = (...ids) => news.checkingState(SILENT, "", hold.waitingList(), ids, hold.setAsideItems()).checking;

test("A paid while the tab's later checkout may be being charged: that checkout keeps its order and its proof", () => {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 100, { variationIds: ["X"], code: null });
  hold.markWaiting(A);
  hold.keepHold(TOKEN, 101, { variationIds: ["Y"], code: null }); // Pay pressed for Y: no answer yet, so it is not waited on
  take(news.entryNews(settled(100, true, "X"), A));
  assert.equal(hold.waiting(), false);
  assert.equal(hold.holdProof(), TOKEN);
  assert.equal(hold.tabOrder(), 101);
  // Y itself paid: everything goes
  hold.orderPaid(101, ["Y"]);
  assert.equal(hold.holdProof(), null);
  assert.equal(hold.tabOrder(), null);
});

test("what a late order bought leaves the list it was bought from: the cart, or the Buy now item", () => {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 100, { variationIds: ["X"], code: null });
  hold.markWaiting(A);
  hold.markWaiting({ ...B, buyNow: true });
  assert.equal(hold.wasBuyNow(100, ["X"]), false);
  assert.equal(hold.wasBuyNow(101, ["Y"]), true);
  assert.deepEqual(hold.waitingList()[1], { ...B, buyNow: true });
  // not waited on: the tab's latest checkout says
  hold.keepHold(TOKEN, 102, { variationIds: ["Z"], code: null, buyNow: true });
  assert.equal(hold.wasBuyNow(102, ["Z"]), true);
  // no order known (made on another device): the list whose quote said it was being checked
  hold.markWaiting({ order: null, variationIds: ["W"], code: null, buyNow: true });
  assert.equal(hold.wasBuyNow(PHONE, ["W"]), true);
  assert.equal(hold.wasBuyNow(PHONE, ["V"]), false);
});

test("a check that ended with nobody knowing how: Pay stays off for its items whatever other payments' news says", () => {
  twoUnsure();
  take(news.entryNews(SILENT, A), askedLongEnough()); // staff cancelled A while it was unanswered
  assert.equal(hasPayOff("X"), true);
  assert.equal(news.unansweredHere(hold.waitingList(), ["X"]), true);
  assert.equal(news.unansweredHere(hold.waitingList(), ["X", "Y"]), false, "B is still being checked");
  assert.equal(news.unansweredHere(hold.waitingList(), ["Z"]), false);
  // B not paid: only B is called not charged, and only Y can be paid
  const b = take(news.entryNews(settled(101, false, "Y"), B));
  assert.equal(news.noteWords(b.note, hold.waitingList(), "payable"), ONE_NOT_PAID);
  assert.equal(hasPayOff("X", "Y"), true);
  assert.equal(hasPayOff("Y"), false);
  assert.equal(news.unansweredHere(hold.waitingList(), ["X", "Y"]), true);
  // X is never counted as not paid, and emptying the cart keeps the proof
  assert.deepEqual(news.leftInCart([{ variationId: "X", quantity: 1 }], hold.waitingList()), { checking: 1, unpaid: 0 });
  assert.equal(hold.cartEmptied(), false);
  // still asked about: no news changes nothing, a definite answer is taken whichever way it goes
  const [on] = hold.waitingList();
  assert.equal(news.entryNews(SILENT, on), null);
  assert.equal(news.entryNews(settled(100, false, "X"), on).note, NOT_PAID);
  assert.equal(take(news.entryNews(settled(100, true, "X"), on)).paid.orderId, 100);
  assert.equal(hold.waiting(), false);
});

test("a guest who signs in while their payment is checked keeps the wait and its proof", () => {
  twoUnsure();
  hold.holdAccount("hana@spinhobby.test");
  assert.deepEqual(hold.waitingList(), [A, B]);
  assert.equal(hold.holdProof(), TOKEN);
  assert.equal(hasPayOff("X"), true);
  // the account then changes to someone else's: nothing of it is shown to them
  hold.holdAccount("kenji@spinhobby.test");
  assert.equal(hold.waiting(), false);
  assert.equal(hold.holdProof(), null);
});

test("signing in again keeps what was paid for as a guest meanwhile, each payment with the proof that is its own", () => {
  hold.holdAccount("hana@spinhobby.test");
  hold.keepHold(TOKEN, 100);
  hold.markWaiting(A);
  hold.holdAccount("");
  hold.keepHold(TOKEN_2, 101); // Y paid for as a guest, and unsure too
  hold.markWaiting(B);
  assert.equal(hasPayOff("X"), true);
  assert.equal(hasPayOff("Y"), true);
  hold.holdAccount("hana@spinhobby.test");
  assert.equal(hold.setAsideItems(), null);
  assert.deepEqual(hold.waitingList(), [{ ...A, holdToken: TOKEN }, B]);
  assert.equal(hold.holdProof(), TOKEN_2);
  assert.equal(hasPayOff("X"), true);
  assert.equal(hasPayOff("Y"), true);
  const [a, b] = hold.waitingList();
  const sent = (on) => JSON.parse(hold.withHold(news.askAbout(on, { country: "CA", province: "AB" }), on.holdToken)).holdToken;
  assert.equal(sent(a), TOKEN);
  assert.equal(sent(b), TOKEN_2);
  // someone else signing in instead takes over neither what was set aside nor its proof
  hold.holdAccount("");
  hold.holdAccount("kenji@spinhobby.test");
  assert.equal(hold.waiting(), false);
});

test("a new token of the tab leaves the payments waited on their own", () => {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 100);
  hold.markWaiting(A);
  hold.keepHold(TOKEN, 101);
  assert.deepEqual(hold.waitingOn(), A, "the same token: nothing to keep apart");
  hold.keepHold(TOKEN_2, 102);
  assert.deepEqual(hold.waitingOn(), { ...A, holdToken: TOKEN });
  assert.deepEqual(saved(), [[A.order, TOKEN]], "and it is never overwritten");
});

test("a payment being checked is taken for the tab's latest checkout only when that held one of its items", () => {
  hold.holdAccount("hana@spinhobby.test");
  hold.keepHold(TOKEN, 299, { variationIds: ["C"], code: "PUB" }); // declined, or never finished
  hold.markChecked({ variationIds: ["A"], code: "PUB" }); // the server is checking the phone's payment for A
  assert.deepEqual(hold.waitingList(), [{ order: null, variationIds: ["A"], code: "PUB" }]);
  hold.markChecked({ variationIds: ["A"], code: null }); // said again: nothing is added
  assert.equal(hold.waitingList().length, 1);
  // it went through: the confirmation, and nothing is waited on any more
  const on = hold.waitingOn();
  assert.equal(news.askAbout(on, { country: "CA", province: "AB" }).discountCode, "PUB");
  assert.equal(take(news.entryNews(settled(PHONE, true, "A"), on)).paid.orderId, PHONE);
  assert.equal(hold.waiting(), false);
  // the tab's own latest checkout: with everything it held, whatever is left of the cart now
  hold.keepHold(TOKEN, 301, { variationIds: ["A", "D"], code: null });
  hold.markChecked({ variationIds: ["A"], code: null });
  assert.deepEqual(hold.waitingList(), [{ order: 301, variationIds: ["A", "D"], code: null, guessed: true }]);
  // an order kept by an earlier version came alone
  hold.forgetHold();
  store.set("spin.checkoutOrder", "302");
  hold.markChecked({ variationIds: ["A"], code: null });
  assert.deepEqual(hold.waitingList(), [{ order: 302, variationIds: ["A"], code: null, guessed: true }]);
});

test("the tab's own unfinished checkout of an item, then the same item paid for on another device: the news is that payment's", () => {
  const checkedElsewhere = () => {
    hold.forgetHold();
    hold.holdAccount("hana@spinhobby.test");
    hold.keepHold(TOKEN, 299, { variationIds: ["A"], code: null, buyNow: true }); // declined, or its PayPal window closed
    hold.markChecked({ variationIds: ["A"], code: null });
    return hold.waitingOn();
  };
  // it went through: its confirmation, from the cart's own quote or the payment's
  let on = checkedElsewhere();
  assert.equal(hold.wasBuyNow(PHONE, ["A"]), true);
  assert.equal(news.cartNews(settled(PHONE, true, "A"), cart("A")).paid.orderId, PHONE);
  assert.equal(take(news.entryNews(settled(PHONE, true, "A"), on)).paid.orderId, PHONE);
  assert.equal(hold.waiting(), false);
  // it didn't: the wait ends without a claim, and Pay comes on
  on = checkedElsewhere();
  assert.equal(take(news.entryNews(settled(PHONE, false, "A"), on)).note, CHECK_ENDED);
  assert.equal(hasPayOff("A"), false);
  // the guess was right (the page was reloaded before its answer came): said as for any payment of the tab
  on = checkedElsewhere();
  assert.equal(take(news.entryNews(settled(299, false, "A"), on)).note, NOT_PAID);
  assert.equal(hold.waiting(), false);
  // an order the tab knows for certain is never settled by another one's news
  hold.keepHold(TOKEN, 299, { variationIds: ["A"], code: null });
  hold.markWaiting({ order: 299, variationIds: ["A"], code: null });
  assert.equal(take(news.entryNews(settled(PHONE, false, "A"), hold.waitingOn())).note, "");
  assert.equal(hasPayOff("A"), true);
});

test("a payment made on another device ends without a claim, and never ends the wait for another one", () => {
  hold.holdAccount("hana@spinhobby.test");
  hold.markChecked({ variationIds: ["A"], code: null });
  hold.markChecked({ variationIds: ["D"], code: null });
  const [a, d] = hold.waitingList();
  hold.orderPaid(400, ["Z"]); // an ordinary payment of this tab for something else
  assert.deepEqual(hold.waitingList(), [a, d]);
  assert.equal(take(news.entryNews(settled(PHONE, false, "A"), a)).note, CHECK_ENDED);
  assert.deepEqual(hold.waitingList(), [d]);
  assert.equal(hasPayOff("A"), false);
  assert.equal(hasPayOff("D"), true);
});

test("the empty cart says a payment is being checked, and how it ended", () => {
  twoUnsure();
  assert.equal(news.emptyCartWords(hold.waitingList()), CHECKING_EMPTY);
  take(news.entryNews(SILENT, A), askedLongEnough());
  assert.equal(news.emptyCartWords(hold.waitingList()), CHECKING_EMPTY, "B is still being checked");
  const b = take(news.entryNews(settled(101, false, "Y"), B));
  assert.equal(news.emptyCartWords(hold.waitingList()), UNANSWERED_EMPTY);
  assert.equal(news.noteWords(b.note, hold.waitingList(), "unpayable"), ONE_NOT_PAID);
  const a = take(news.entryNews(settled(100, false, "X"), A));
  assert.equal(news.emptyCartWords(hold.waitingList()), "");
  assert.equal(news.noteWords(a.note, hold.waitingList(), "unpayable"), NOT_PAID_EMPTY);
  assert.equal(news.noteWords(a.note, hold.waitingList(), "changed"), NOT_PAID_UPDATE_FIRST);
  assert.equal(news.noteWords(a.note, hold.waitingList(), "payable"), NOT_PAID);
  assert.equal(news.noteWords(CHECK_ENDED, [B], "unpayable"), CHECK_ENDED);
});

test("paid after a cancel: the confirmation ends with tracking or with collecting, never both, and with neither while it can't tell", () => {
  assert.match(eitherWay("ship"), /^your tracking once it ships, or a full refund/);
  assert.doesNotMatch(eitherWay("ship"), /collect/);
  assert.match(eitherWay("pickup"), /^when it is ready to collect, or a full refund/);
  assert.doesNotMatch(eitherWay("pickup"), /ship|tracking/);
  assert.doesNotMatch(eitherWay(null), /ship|tracking|collect/);
  assert.match(eitherWay(null), /or a full refund/);
});

test("the server's silence keeps Pay off for a while only: then the page says it can't tell, and asks less often", () => {
  twoUnsure();
  take(news.entryNews(SILENT, A));
  assert.equal(hasPayOff("X"), true);
  assert.equal(news.unansweredHere(hold.waitingList(), ["X"]), false, "just asked: it may still be on its way");
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["X"], null).asksAgain, 30_000);
  const [a] = hold.waitingList();
  assert.equal(news.cantTell(a, a.unansweredSince + news.ASK_FOR_MS - 1), false);
  assert.equal(news.cantTell(a, a.unansweredSince + news.ASK_FOR_MS), true);
  // silent again: since when doesn't move
  assert.equal(news.entryNews(SILENT, a), null);
  // the server checks it after all (the charge reached it late): the time starts over
  assert.deepEqual(take(news.entryNews(STILL, a)), { ended: [], answered: a, unsure: null, payError: null, note: "" });
  assert.deepEqual(hold.waitingList(), [A, B]);

  take(news.entryNews(SILENT, A), askedLongEnough());
  assert.equal(hasPayOff("X"), true, "Pay opens only when the buyer chooses to pay again");
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["X"], null).asksAgain, 300_000);
  assert.equal(news.checkingState(STILL, "", hold.waitingList(), ["X"], null).asksAgain, 30_000, "the server says it is checked");
  assert.equal(news.askEvery(hold.waitingList()), 30_000, "B is still being checked");
  assert.equal(news.askEvery(hold.waitingList().slice(0, 1)), 300_000);
});

test("a payment let go of opens Pay for its items, and is still the tab's own if it turns out to be paid", () => {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 100, { variationIds: ["X"], code: null });
  hold.markWaiting(A);
  hold.letGo(A);
  assert.equal(hasPayOff("X"), false);
  assert.equal(hold.holdProof(), TOKEN);
  assert.equal(news.cartNews(settled(100, true, "X"), cart("X")).paid.orderId, 100);
  assert.equal(news.cartNews(settled(100, false, "X"), cart("X")), null, "refused: the buyer was told so already");
});

/** The API's answer about the very order a quote named, beside whatever the quote says by itself. */
const named = (state, order = A, quote = SILENT) => ({
  ...quote,
  aboutOrder: {
    orderId: order.order,
    state,
    status: { paid: "shipped", refunded: "refunded", unpaid: "cancelled", checking: "pending" }[state],
    items: order.variationIds.map((variationId) => ({ variationId, quantity: 1 })),
  },
});

test("the order named is answered for, whatever a quote says by itself of a later one", () => {
  for (const quote of [SILENT, STILL, settled(120, false, "X"), settled(120, true, "X")]) {
    assert.deepEqual(news.entryNews(named("paid", A, quote), A).paid, {
      orderId: 100,
      paid: true,
      status: "shipped",
      items: [{ variationId: "X", quantity: 1 }],
    });
    assert.deepEqual(news.entryNews(named("unpaid", A, quote), A), { ended: [A], unsure: "", payError: "", note: NOT_PAID });
    assert.deepEqual(news.entryNews(named("refunded", A, quote), A), { ended: [A], unsure: "", payError: "", note: REFUNDED });
    assert.equal(news.entryNews(named("checking", A, quote), A), null);
  }
  const late = named("paid");
  late.aboutOrder.afterCancel = true;
  assert.equal(checksItemsFirst(news.entryNews(late, A).paid), true);
});

test("a payment the shop is checking after all never counts as one nobody can tell about", () => {
  twoUnsure();
  take(news.entryNews({ ...SILENT, aboutOrder: null }, A), askedLongEnough()); // no proof, or the shop can't tell: as before
  const silent = hold.waitingOn();
  assert.equal(news.cantTell(silent), true);
  assert.deepEqual(take(news.entryNews(named("checking"), silent)).answered, silent);
  assert.equal(news.cantTell(hold.waitingOn()), false);
  assert.equal(hasPayOff("X"), true);
});

test("an order that is only a guess is answered for when it was paid; otherwise the payment meant may be another one", () => {
  const guess = { ...A, guessed: true };
  assert.equal(news.entryNews(named("paid", A, STILL), guess).paid.orderId, 100);
  assert.equal(news.entryNews(named("unpaid", A, STILL), guess), null);
  assert.deepEqual(news.entryNews(named("unpaid"), guess).unanswered, guess);
  assert.deepEqual(news.entryNews(named("unpaid", B), A).unanswered, A, "an answer about another order is not this one's");
  // with no order known there is nothing to name
  assert.equal("aboutOrder" in news.askAbout({ ...A, order: null }, { country: "CA", province: "AB" }), false);
});

test("a payment the shop said was paid is never called one nobody can tell about, however long its confirmation takes", () => {
  twoUnsure();
  take(news.entryNews(SILENT, A), askedLongEnough());
  hold.markTaken(100);
  assert.equal(news.unansweredHere(hold.waitingList(), ["X"]), false);
  assert.equal(hasPayOff("X"), true);
});

test("a charge under way when the buyer is signed out: its answer is taken, and nothing is left set aside for it", () => {
  for (const settle of [() => hold.letGo(A), () => hold.orderPaid(100, ["X"])]) {
    hold.holdAccount("hana@spinhobby.test");
    hold.keepHold(TOKEN, 100, { variationIds: ["X"], code: null });
    hold.markWaiting(A);
    hold.markWaiting(B);
    hold.holdAccount("");
    assert.deepEqual(hold.setAsideItems(), ["X", "Y"]);
    settle();
    assert.deepEqual(hold.setAsideItems(), ["Y"], "the other payment is still theirs to hear about");
    hold.orderPaid(101, ["Y"]);
    assert.equal(hold.setAsideItems(), null);
    hold.forgetHold();
  }
});

test("a page that opened after the buyer left another one is told when that one's charge begins or ends", () => {
  let told = 0;
  const stop = hold.onLeftCharge(() => told++);
  hold.leftChargeMoved();
  stop();
  hold.leftChargeMoved();
  assert.equal(told, 1);
});
