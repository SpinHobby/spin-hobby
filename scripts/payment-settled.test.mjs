// Tests for src/v3/checkout/paymentSettled.ts (what checkout does once an unsure payment of this tab is settled), the rules in
// quoteChanges.ts that start the "still checking" state at once, and what src/v3/checkout/ownHold.ts keeps for the tab around it.
// Run with `npm run test:checkout` (Node's own test runner, reading the TypeScript as it is).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const { afterOutcome, afterPurchase, CHECK_ENDED, checkingNow, checksItemsFirst, eitherWay, NOT_PAID, outcomeOf } =
  await import("../src/v3/checkout/paymentSettled.ts");
const { noCertainAnswer, totalsMovedBy, unconfirmedBy } = await import("../src/v3/checkout/quoteChanges.ts");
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

beforeEach(() => {
  store.clear();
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
  // a reload still knows it is waiting
  assert.deepEqual(JSON.parse(store.get("spin.checkoutWaiting")), ON);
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
    hold.markWaiting(ON);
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
  const saved = globalThis.sessionStorage;
  globalThis.sessionStorage = {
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
    globalThis.sessionStorage = saved;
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
  // that other order is paid: the proof and the wait stay, since 149 is still being checked
  hold.orderPaid(160);
  assert.equal(hold.holdProof(), TOKEN);
  assert.deepEqual(hold.waitingOn(), ON);
  assert.equal(hold.tabOrder(), null);
  assert.equal(hold.cartEmptied(), false);
  // the waited-on order is paid: everything goes
  hold.orderPaid(149);
  assert.equal(hold.holdProof(), null);
  assert.equal(hold.waiting(), false);
  // a marker from before (a reload across the update) waits on anything
  store.set("spin.checkoutWaiting", "1");
  assert.deepEqual(hold.waitingOn(), { order: null, variationIds: [], code: null });
  hold.orderPaid(170);
  assert.equal(hold.waiting(), false);
});

// ---- Round G: every unsure payment of the tab is followed, not only the first (audit F-1), and the checking page never stops asking
// (F-2), the code goes with an emptied cart (F-3), and a buyer signed out while their payment is checked is told so (F-5).

/** What Checkout.tsx does with news (takeNews): the paid order leaves the list (orderPaid), an ended one stops being waited on. */
function take(action) {
  if (!action) return action;
  if (action.paid) hold.orderPaid(action.paid.orderId);
  else if (action.endAll) hold.stopWaiting();
  else for (const order of action.ended) hold.stopWaiting(order);
  return action;
}
const A = { order: 100, variationIds: ["X"], code: null };
const B = { order: 101, variationIds: ["Y"], code: null };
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

test("a second unsure payment on another cart is waited on beside the first; one is still written as before", () => {
  hold.holdAccount("");
  hold.keepHold(TOKEN, 100);
  hold.markWaiting(A);
  // one payment: the single object round F wrote, so a tab keeps its wait if the website is rolled back
  assert.deepEqual(JSON.parse(store.get("spin.checkoutWaiting")), A);
  hold.keepHold(TOKEN, 101);
  hold.markWaiting(B);
  assert.deepEqual(hold.waitingList(), [A, B]);
  assert.deepEqual(JSON.parse(store.get("spin.checkoutWaiting")), [A, B]);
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
  assert.deepEqual(hold.waitingList(), [A]);
  assert.equal(hold.holdProof(), TOKEN, "A is still checked: the proof stays");
  assert.equal(hold.cartEmptied(), false);
  // B's own quote says the same
  hold.markWaiting(B);
  assert.equal(news.entryNews(settled(101, true, "Y"), B).paid.orderId, 101);
});

test("two unsure payments: B not paid gives the one not-paid sentence, and Pay comes on for [Y] only", () => {
  twoUnsure();
  const action = take(news.cartNews(settled(101, false, "Y"), cart("Y")));
  assert.deepEqual(action, { ended: [101], unsure: "", payError: "", note: NOT_PAID });
  assert.deepEqual(hold.waitingList(), [A]);
  // [Y]'s payment is settled: Pay on; [X]'s is still waited on: Pay off for a cart that holds X
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["Y"], null).checking, false);
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["Y", "X"], null).checking, true);
  // the same from B's own quote
  hold.markWaiting(B);
  assert.deepEqual(news.entryNews(settled(101, false, "Y"), B), { ended: [101], unsure: "", payError: "", note: NOT_PAID });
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
  });
  const action = take(news.entryNews(settled(100, true, "X"), A));
  assert.equal(action.paid.orderId, 100);
  assert.deepEqual(afterPurchase([{ variationId: "Y", quantity: 1 }], action.paid.items), [{ variationId: "Y", quantity: 1 }]);
  // B is still waited on: back at checkout, [Y] stays off until its news
  assert.deepEqual(hold.waitingList(), [B]);
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["Y"], null).checking, true);
  // a paid order that is not the tab's own (another checkout of the account for these items) is never shown as a confirmation
  hold.forgetHold();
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
  hold.stopWaiting(101);
  assert.deepEqual(news.leftInCart(left, hold.waitingList()), { checking: 0, unpaid: 2 });
  // nothing left: nothing to say
  assert.deepEqual(news.leftInCart([{ variationId: "X", quantity: 0 }], [B]), { checking: 0, unpaid: 0 });
});

test("two unsure payments settled in either order, with the cart holding A's items, B's, both or neither", () => {
  // A paid (its own quote) while B is checked, then B not paid (the cart's quote of [Y])
  twoUnsure();
  take(news.entryNews(settled(100, true, "X"), A));
  assert.deepEqual(hold.waitingList(), [B]);
  take(news.cartNews(settled(101, false, "Y"), cart("Y")));
  assert.equal(hold.waiting(), false);
  assert.equal(hold.cartEmptied(), true, "nothing waited on: emptying the cart forgets the proof");
  assert.equal(hold.holdProof(), null);

  // B paid first (the cart's quote of [Y]), then A not paid (its own quote)
  twoUnsure();
  take(news.cartNews(settled(101, true, "Y"), cart("Y")));
  assert.deepEqual(hold.waitingList(), [A]);
  assert.deepEqual(take(news.entryNews(settled(100, false, "X"), A)).note, NOT_PAID);
  assert.equal(hold.waiting(), false);

  // the cart holds both: the server names only the later order (B). B's news is taken; Pay stays off for [X, Y] until A's comes
  twoUnsure();
  const both = take(news.cartNews(settled(101, false, "Y"), cart("X", "Y")));
  assert.deepEqual(both.ended, [101]);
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
  hold.forgetHold();
  twoUnsure();
  assert.deepEqual(news.cartNews(SILENT, cart("Z")), { ended: [], unsure: "", payError: null, note: "" });
  assert.equal(news.checkingState(SILENT, "", hold.waitingList(), ["Z"], null).checking, false);
  assert.deepEqual(news.askable(hold.waitingList()), [A, B]);
  assert.equal(news.entryNews(STILL, A), null, "still checked: nothing said");
  // a check that ended without the server saying how: said once per payment, never "went through" or "not charged"
  assert.deepEqual(take(news.entryNews(SILENT, B)), { ended: [101], unsure: "", payError: "", note: CHECK_ENDED });
  assert.deepEqual(hold.waitingList(), [A]);
  // the cart's own quote's silence is not taken as A's end (a cart of both is told of the later order only): A is asked instead
  assert.deepEqual(news.cartNews(SILENT, cart("X")), { ended: [], unsure: "", payError: null, note: "", askEach: true });
});

test("each order is forgotten when it is settled, and a marker from before still waits on anything", () => {
  twoUnsure();
  hold.stopWaiting(101);
  assert.deepEqual(hold.waitingList(), [A]);
  hold.stopWaiting(999); // not waited on: nothing changes
  assert.deepEqual(hold.waitingList(), [A]);
  hold.orderPaid(100);
  assert.equal(hold.waiting(), false);
  assert.equal(hold.holdProof(), null, "the last one paid: everything is forgotten");
  store.set("spin.checkoutWaiting", "1");
  assert.deepEqual(hold.waitingList(), [{ order: null, variationIds: [], code: null }]);
  assert.deepEqual(news.askable(hold.waitingList()), [], "nothing to ask about: the cart's quote says how it ended, as before");
  assert.deepEqual(news.cartNews(SILENT, cart("X")), { ended: [null], endAll: false, unsure: "", payError: "", note: CHECK_ENDED });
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
  assert.equal(hold.holdProof(), TOKEN);
  assert.deepEqual(hold.waitingOn(), { ...ON, order: 150 });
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
  // a guest who signs in is not someone who was signed out: their tab's wait is forgotten as before (round F's decision)
  hold.holdAccount("kenji@spinhobby.test"); // someone else: what was set aside for hana goes
  hold.forgetHold();
  hold.holdAccount("");
  hold.keepHold(TOKEN, 152);
  hold.markWaiting(ON);
  hold.holdAccount("hana@spinhobby.test");
  assert.equal(hold.waiting(), false);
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

test("paid after a cancel: the confirmation ends with tracking or with collecting, never both, and with neither while it can't tell", () => {
  assert.match(eitherWay("ship"), /^your tracking once it ships, or a full refund/);
  assert.doesNotMatch(eitherWay("ship"), /collect/);
  assert.match(eitherWay("pickup"), /^when it is ready to collect, or a full refund/);
  assert.doesNotMatch(eitherWay("pickup"), /ship|tracking/);
  assert.doesNotMatch(eitherWay(null), /ship|tracking|collect/);
  assert.match(eitherWay(null), /or a full refund/);
});
