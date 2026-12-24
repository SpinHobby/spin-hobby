// Tests for src/v3/checkout/ownHold.ts (the proof of this tab's own unfinished checkout, sent with the quote and the checkout).
// Run with `npm run test:checkout` (Node's own test runner, reading the TypeScript as it is).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const {
  alreadyTaken,
  forgetHold,
  holdAccount,
  holdProof,
  keepHold,
  letGo,
  markChecked,
  markTaken,
  markWaiting,
  orderPaid,
  placedEmail,
  rememberPlacedEmail,
  sentEmail,
  setAsideItems,
  waitingList,
  withHold,
} = await import("../src/v3/checkout/ownHold.ts");
const TOKEN = "a".repeat(20) + "B-_" + "9".repeat(20);
const OTHER = "z".repeat(43);

beforeEach(() => forgetHold());

test("no checkout yet: nothing is added", () => {
  assert.equal(holdProof(), null);
  assert.equal(withHold('{"items":[]}'), '{"items":[]}');
  assert.equal(withHold({ items: [] }), '{"items":[]}');
});

test("the token of the latest checkout goes with the quote and the next checkout", () => {
  keepHold(TOKEN);
  assert.deepEqual(JSON.parse(withHold('{"country":"CA"}')), { country: "CA", holdToken: TOKEN });
  keepHold(OTHER);
  assert.equal(holdProof(), OTHER);
});

test("it outlives a reload of the tab (sessionStorage) and is forgotten once paid or emptied", () => {
  keepHold(TOKEN);
  assert.equal(store.get("spin.checkoutHold"), TOKEN);
  forgetHold();
  assert.equal(holdProof(), null);
  assert.equal(store.has("spin.checkoutHold"), false);
  store.set("spin.checkoutHold", TOKEN); // what a reloaded page finds
  assert.equal(holdProof(), TOKEN);
});

test("the email sent with an order is kept with it, however the wait on it began, and goes with it", () => {
  const held = { variationIds: ["v1"], code: null };
  keepHold(TOKEN, 7, { ...held, email: "hana@example.com" });
  assert.equal(sentEmail(7), "hana@example.com");
  markChecked(held); // a reloaded tab learns from a quote that its payment is being checked
  assert.deepEqual(waitingList(), [{ order: 7, ...held, email: "hana@example.com", guessed: true }]);
  assert.equal(sentEmail(8), null);
  orderPaid(7, ["v1"]);
  assert.equal(sentEmail(7), null);
  assert.equal([...store.values()].join().includes("hana@example.com"), false);
});

test("an order kept without an email, or with something that isn't one, still waits, and names none", () => {
  for (const email of [undefined, 42, "hana", "a b@example.com"]) {
    markWaiting({ order: 7, variationIds: ["v1"], code: null, email });
    assert.deepEqual(waitingList(), [{ order: 7, variationIds: ["v1"], code: null }]);
    assert.equal(sentEmail(7), null);
    forgetHold();
  }
});

test("the email of the order placed last outlives the emptied cart, not the next order or a change of account", () => {
  holdAccount("");
  rememberPlacedEmail(7, "hana@example.com");
  forgetHold();
  holdAccount("");
  assert.equal(placedEmail(7), "hana@example.com");
  assert.equal(placedEmail(8), null);
  rememberPlacedEmail(8, null);
  assert.equal(placedEmail(7), null);
  rememberPlacedEmail(7, "hana@example.com");
  forgetHold();
  holdAccount("someone@example.com");
  assert.equal(placedEmail(7), null);
});

test("what an order bought is marked as taken out of the cart once, for as long as news of it may come", () => {
  const on = { order: 7, variationIds: ["v1"], code: null };
  assert.equal(markTaken(7), false); // nothing waits on it: its news came first
  keepHold(TOKEN, 7, on);
  markWaiting(on);
  markWaiting({ ...on, order: 8, variationIds: ["v2"] });
  assert.equal(alreadyTaken(7), false);
  assert.equal(markTaken(7), true);
  assert.equal(markTaken(7), false);
  assert.deepEqual([alreadyTaken(7), alreadyTaken(8)], [true, false]);
  letGo(on); // its order is still the tab's latest checkout, whose news is still taken
  assert.equal(alreadyTaken(7), true);
  orderPaid(7, ["v1"]);
  assert.equal(alreadyTaken(7), false);
});

test("it is marked too while the buyer is signed out, and still is once they are back", () => {
  const on = { order: 7, variationIds: ["v1"], code: null };
  holdAccount("hana@example.com");
  keepHold(TOKEN, 7, on);
  markWaiting(on);
  holdAccount("");
  assert.deepEqual(setAsideItems(), ["v1"]);
  assert.equal(markTaken(7), true);
  assert.equal(markTaken(7), false);
  holdAccount("hana@example.com");
  assert.equal(alreadyTaken(7), true);
  assert.equal(holdProof(), TOKEN);
});

test("anything that isn't a token is never kept or sent", () => {
  for (const wrong of [undefined, null, "", 42, "short", `${TOKEN}x`]) keepHold(wrong);
  assert.equal(holdProof(), null);
  store.set("spin.checkoutHold", "tampered value");
  assert.equal(holdProof(), null);
});
