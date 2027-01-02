// Tests for src/v3/checkout/ownHold.ts (the proof of this tab's own unfinished checkout, sent with the quote and the checkout).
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
  addKeptToken,
  alreadyTaken,
  chargedHere,
  forgetHold,
  holdAccount,
  holdProof,
  keepHold,
  keptTokens,
  letGo,
  markChecked,
  markTaken,
  markWaiting,
  orderPaid,
  onWaitsChange,
  placedEmail,
  proofFor,
  rememberPlacedEmail,
  sentEmail,
  setAsideItems,
  stopWaiting,
  tabOrder,
  takeOver,
  WAIT_KEPT_MS,
  waitingList,
  withHold,
} = await import("../src/v3/checkout/ownHold.ts");
const TOKEN = "a".repeat(20) + "B-_" + "9".repeat(20);
const OTHER = "z".repeat(43);

beforeEach(() => {
  forgetHold();
  browser.clear();
});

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
  assert.equal(proofFor(["v1"]), TOKEN);
});

/** Runs `fn` as another tab of this browser would: with the browser's storage, and nothing of this tab's. */
function inAnotherTab(fn) {
  const mine = [...store];
  store.clear();
  fn();
  store.clear();
  for (const [key, value] of mine) store.set(key, value);
}
const REM = { order: 7, variationIds: ["v1"], code: null, email: "hana@example.com" };
const MIKU = { order: 8, variationIds: ["v2"], code: null };

test("a payment waited on is known to every tab, with its proof, and still once the tab that asked for it is closed", () => {
  holdAccount("");
  keepHold(TOKEN, 7, REM);
  markWaiting(REM);
  inAnotherTab(() => {
    holdAccount("");
    assert.deepEqual(waitingList(), [{ ...REM, holdToken: TOKEN }]);
    assert.equal(chargedHere(7), false);
    assert.equal(holdProof(), null);
    assert.equal(proofFor(["v1", "v9"]), TOKEN); // about its items, the shop then says the same as in the first tab
    assert.equal(proofFor(["v9"]), null);
    keepHold(OTHER, 8, MIKU);
    markWaiting(MIKU);
    orderPaid(8, ["v2"]); // its own purchase of something else leaves the first one waited on
    assert.deepEqual(waitingList(), [{ ...REM, holdToken: TOKEN }]);
    stopWaiting(REM); // heard here first
  });
  assert.deepEqual(waitingList(), []);
  assert.equal(chargedHere(7), true);
  assert.equal(holdProof(), TOKEN);
});

test("an order found paid takes the tab's proof with it, so its items can be bought again while another payment is checked", () => {
  holdAccount("");
  for (const on of [REM, MIKU]) {
    keepHold(TOKEN, on.order, on);
    markWaiting(on);
  }
  orderPaid(REM.order, REM.variationIds);
  assert.equal(proofFor(REM.variationIds), null);
  assert.equal(withHold({ items: [] }), '{"items":[]}');
  // the other payment is still waited on and proven, and paying for its items again takes its checkout over with that proof
  assert.deepEqual(waitingList(), [{ ...MIKU, holdToken: TOKEN }]);
  assert.equal(proofFor(MIKU.variationIds), TOKEN);
  const [other] = waitingList();
  takeOver(other);
  letGo(other);
  assert.deepEqual([holdProof(), tabOrder()], [TOKEN, MIKU.order]);
});

test("no payment is waited on for longer than a day, so a leftover never keeps Pay off for good", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  holdAccount("");
  keepHold(TOKEN, 7, REM);
  markWaiting(REM);
  t.mock.timers.tick(WAIT_KEPT_MS - 1);
  assert.equal(waitingList().length, 1);
  markWaiting(MIKU);
  t.mock.timers.tick(1);
  assert.deepEqual(waitingList(), [MIKU]);
});

test("a payment past its day leaves the browser's storage when the list is read, and the others stay as they were", (t) => {
  const key = "spinhobby-checkout-waiting";
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  holdAccount("");
  keepHold(TOKEN, 7, REM);
  markWaiting(REM);
  t.mock.timers.tick(WAIT_KEPT_MS - 1);
  markWaiting(MIKU);
  const both = browser.get(key);
  waitingList();
  assert.equal(browser.get(key), both);
  t.mock.timers.tick(1);
  waitingList();
  assert.deepEqual(JSON.parse(browser.get(key)), [{ ...MIKU, holdToken: TOKEN, account: "", since: 1_000_000 + WAIT_KEPT_MS - 1 }]);
  t.mock.timers.tick(WAIT_KEPT_MS);
  waitingList();
  assert.equal(browser.has(key), false);
});

test("whose a payment is goes with it: set aside for a tab opened after they signed out, dropped once someone else signs in", () => {
  holdAccount("hana@example.com");
  keepHold(TOKEN, 7, REM);
  markWaiting(REM);
  inAnotherTab(() => {
    holdAccount("");
    assert.deepEqual([waitingList(), setAsideItems(), proofFor(["v1"])], [[], ["v1"], null]);
  });
  inAnotherTab(() => {
    holdAccount("hana@example.com");
    assert.deepEqual([waitingList(), setAsideItems()], [[{ ...REM, holdToken: TOKEN }], null]);
  });
  inAnotherTab(() => {
    holdAccount("kenji@example.com");
    assert.deepEqual([waitingList(), setAsideItems()], [[], null]);
  });
  holdAccount("hana@example.com");
  assert.deepEqual(waitingList(), []);
});

test("a wait kept by one tab before the tabs shared them is shared from the next look on, once", () => {
  holdAccount("");
  keepHold(TOKEN, 7, REM);
  store.set("spin.checkoutWaiting", JSON.stringify(REM));
  holdAccount("");
  holdAccount("");
  assert.deepEqual(waitingList(), [REM]);
  assert.equal(store.has("spin.checkoutWaiting"), false);
  inAnotherTab(() => {
    holdAccount("");
    assert.equal(proofFor(["v1"]), TOKEN);
  });
});

test("what is not a list of waits counts as none", () => {
  for (const wrong of ["{", "1", '{"order":7}', "[null]", '[{"order":7,"variationIds":["v1"]}]']) {
    browser.set("spinhobby-checkout-waiting", wrong);
    assert.deepEqual(waitingList(), [], wrong);
  }
});

test("a page is told which payments another tab stopped waiting on, each with its proof, and is told once it comes back", () => {
  const listeners = {};
  globalThis.window = {
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener: (type) => delete listeners[type],
  };
  const told = [];
  const stop = onWaitsChange((ended) => told.push(ended.map((w) => [w.order, w.holdToken])));
  const key = "spinhobby-checkout-waiting";
  holdAccount("");
  keepHold(TOKEN, 7, REM);
  markWaiting(REM);
  markWaiting(MIKU);
  const oldValue = browser.get(key);
  inAnotherTab(() => stopWaiting(REM));
  listeners.storage({ key, oldValue });
  listeners.storage({ key: "spinhobby-cart-v3", oldValue: "[]" });
  listeners.pageshow({ persisted: false });
  listeners.pageshow({ persisted: true });
  assert.deepEqual(told, [[[7, TOKEN]], []]);
  stop();
  assert.deepEqual(listeners, {});
  delete globalThis.window;
});

test("a wait this page ended stays ended when another tab, saving at the same moment, puts it back", () => {
  const listeners = {};
  globalThis.window = { addEventListener: (type, fn) => (listeners[type] = fn), removeEventListener: () => {} };
  let told = 0;
  onWaitsChange(() => told++);
  const key = "spinhobby-checkout-waiting";
  const saved = (change) => {
    browser.set(key, JSON.stringify(change));
    listeners.storage({ key, oldValue: null });
  };
  holdAccount("");
  keepHold(TOKEN, 7, REM);
  markWaiting(REM);
  const [asked] = JSON.parse(browser.get(key));
  letGo(REM);
  assert.equal(browser.has(key), false);
  saved([{ ...asked, unansweredSince: Date.now() }]);
  assert.equal(browser.has(key), false);
  assert.equal(told, 1);
  saved([{ ...asked, since: asked.since + 1 }]); // the same order asked for again
  assert.deepEqual(
    waitingList().map((w) => w.order),
    [7],
  );
  delete globalThis.window;
});

test("anything that isn't a token is never kept or sent", () => {
  for (const wrong of [undefined, null, "", 42, "short", `${TOKEN}x`]) keepHold(wrong);
  assert.equal(holdProof(), null);
  store.set("spin.checkoutHold", "tampered value");
  assert.equal(holdProof(), null);
});

test("the tokens of items kept for the shopper go with every quote and checkout, newest first, and outlive the checkout", () => {
  const kept = (n) => String(n).padStart(43, "k");
  assert.equal(withHold({ a: 1 }, null), '{"a":1}');
  addKeptToken("not a token");
  assert.deepEqual(keptTokens(), []);
  addKeptToken(kept(1));
  addKeptToken(kept(2));
  addKeptToken(kept(1));
  assert.deepEqual(JSON.parse(withHold({ a: 1 }, TOKEN)), { a: 1, holdToken: TOKEN, itemHolds: [kept(1), kept(2)] });
  forgetHold();
  assert.deepEqual(JSON.parse(withHold('{"a":1}', null)), { a: 1, itemHolds: [kept(1), kept(2)] });
  for (let n = 3; n < 20; n++) addKeptToken(kept(n));
  assert.equal(keptTokens().length, 10);
  store.clear();
});
