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
const { afterOutcome, afterPurchase, CHECK_ENDED, checkingNow, NOT_PAID, outcomeOf } = await import("../src/v3/checkout/paymentSettled.ts");
const { noCertainAnswer, totalsMovedBy, unconfirmedBy } = await import("../src/v3/checkout/quoteChanges.ts");
const hold = await import("../src/v3/checkout/ownHold.ts");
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
  assert.deepEqual(outcomeOf({ paymentChecking: null, paymentSettled: paid }, { ...waitingTab, covers: false }), elsewhere);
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
