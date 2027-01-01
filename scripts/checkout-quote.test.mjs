// Tests for src/v3/checkout/quoteChanges.ts (what checkout says when the server's totals differ from the ones on screen, and when a
// code is what loses free shipping) and src/v3/checkout/lastOrder.ts (the order the error screen talks about).
// Run with `npm run test:checkout` (Node's own test runner, reading the TypeScript as it is; the website has no other test setup).
import { test } from "node:test";
import assert from "node:assert/strict";
import { changedReason, codeLosesFreeShipping, totalsMovedBy } from "../src/v3/checkout/quoteChanges.ts";
import { RECENT_ORDER_MS, clearPlacedOrder, recentPlacedOrder, rememberPlacedOrder } from "../src/v3/checkout/lastOrder.ts";

const money = (c) => `$${(c / 100).toFixed(2)}`;
const line = (over = {}) => ({ variationId: "v1", name: "Eva Blu-ray", unitPriceCents: 4400, quantity: 1, ...over });
const quote = (over = {}) => ({
  lines: [line()],
  subtotalCents: 4400,
  discountCents: 0,
  discount: null,
  discountMessage: null,
  shippingCents: 899,
  totalCents: 5564,
  warnings: [],
  shippingOption: { id: "spin-hobby:standard", carrier: "Spin Hobby", service: "Standard" },
  ...over,
});
const withCode = quote({ discountCents: 500, discount: { code: "RACE1" }, totalCents: 5039 });

test("the loser of a race for a single-use code: one clean sentence for the code, then the new total", () => {
  const fresh = quote({ discountMessage: "That code has been used up." });
  const said = changedReason({ discountCode: "race6" }, withCode, fresh, money);
  assert.equal(said, "The code RACE6 has been used up, so it has been taken off. Your new total is $55.64: check it, then pay again.");
});

test("each reason the server gives for taking a code off reads as one sentence naming the code", () => {
  // every message of spin-hobby-server src/modules/discounts/discount-math.ts (applyDiscount)
  const cases = [
    ["That code isn't valid.", "The code RACE1 isn't valid, so it has been taken off."],
    ["That code isn't active yet.", "The code RACE1 isn't active yet, so it has been taken off."],
    ["That code has expired.", "The code RACE1 has expired, so it has been taken off."],
    [
      "That code is for free shipping, and pickup is already free.",
      "The code RACE1 is for free shipping, and pickup is already free, so it has been taken off.",
    ],
    ["That code has been used up.", "The code RACE1 has been used up, so it has been taken off."],
    ["That code needs an order of $50.00 or more.", "The code RACE1 needs an order of $50.00 or more, so it has been taken off."],
  ];
  for (const [why, sentence] of cases) {
    const said = changedReason({ discountCode: "RACE1" }, withCode, quote({ discountMessage: why }), money);
    assert.equal(said, `${sentence} Your new total is $55.64: check it, then pay again.`);
    assert.doesNotMatch(said, /\(|That code/);
  }
  // wording the website does not know yet: the plain sentence, then the server's own words as their own sentence
  assert.equal(
    changedReason({ discountCode: "RACE1" }, withCode, quote({ discountMessage: "Codes are paused today" }), money),
    "The code RACE1 is no longer available, so it has been taken off. Codes are paused today. Your new total is $55.64: check it, then pay again.",
  );
});

test("a code dropped without a reason from the server still says so", () => {
  assert.match(
    changedReason({ discountCode: "RACE1" }, withCode, quote(), money),
    /^The code RACE1 is no longer available, so it has been taken off\./,
  );
});

test("a price change names the item, the old and the new price, and the new total", () => {
  const fresh = quote({ lines: [line({ unitPriceCents: 3900 })], subtotalCents: 3900, totalCents: 5039 });
  assert.equal(
    changedReason({}, quote(), fresh, money),
    "The price of Eva Blu-ray changed from $44.00 to $39.00. Your new total is $50.39: check it, then pay again.",
  );
});

test("a sold item points to the note above and asks for the cart to be updated, never a total to pay", () => {
  const fresh = quote({ lines: [], subtotalCents: 0, totalCents: 0, warnings: [{ message: "Eva Blu-ray is sold out." }] });
  assert.equal(
    changedReason({}, quote(), fresh, money),
    "Something in your cart sold or changed: see the note above. Update your cart to continue.",
  );
});

test("a courier option that went is said, with the new total", () => {
  const fresh = quote({ shippingOption: { id: "canada-post:expedited", carrier: "Canada Post", service: "Expedited" }, totalCents: 6000 });
  assert.match(
    changedReason({ shippingOption: "canada-post:xpresspost" }, quote(), fresh, money),
    /delivery option you picked isn't offered any more.*Your new total is \$60\.00/,
  );
});

test("nothing the shopper would notice: no sentence, so paying goes on", () => {
  assert.equal(changedReason({ discountCode: "RACE1" }, withCode, withCode, money), null);
  assert.equal(changedReason({}, quote(), quote(), money), null);
});

test("totals that moved for another reason (tax, shipping) still stop with the new total", () => {
  assert.equal(
    changedReason({}, quote(), quote({ totalCents: 5600 }), money),
    "Your totals changed. Your new total is $56.00: check it, then pay again.",
  );
});

test("free shipping: the line shows only when the code is what takes the items under the line", () => {
  // a $5 code on a $79 item: $74 is under $75, so standard shipping is charged
  const lost = quote({ subtotalCents: 7900, discountCents: 500, discount: { code: "FIVE" }, shippingCents: 899 });
  assert.equal(
    codeLosesFreeShipping(lost, 7500, false, money),
    "With this code your items come to $74.00, under the $75.00 for free shipping: the code takes off $5.00, and shipping is $8.99 instead of free.",
  );
  // the same with the option prices a current API sends: standard is the cheapest, so free without the code
  const standard = { id: "spin-hobby:standard", carrier: "Spin Hobby", service: "Standard", fullCents: 899 };
  const express = { id: "spin-hobby:express", carrier: "Spin Hobby", service: "Express", fullCents: 1999 };
  const options = [standard, express];
  assert.match(
    codeLosesFreeShipping({ ...lost, shippingOption: standard, shippingOptions: options }, 7500, false, money),
    /shipping is \$8\.99 instead of free\.$/,
  );
  // under the line before the code too: the code costs nothing
  assert.equal(codeLosesFreeShipping(quote({ discountCents: 500, discount: { code: "FIVE" } }), 7500, false, money), null);
  // a free-shipping code takes nothing off the goods, so it never costs the free shipping, also with a faster option to pay for
  const free = quote({
    subtotalCents: 7900,
    discount: { code: "SHIPFREE", label: "Free shipping", freeShipping: true },
    shippingCents: 1100,
  });
  assert.equal(codeLosesFreeShipping(free, 7500, false, money), null);
  assert.equal(codeLosesFreeShipping({ ...free, subtotalCents: 4400 }, 7500, false, money), null);
  // still over the line after the code
  assert.equal(
    codeLosesFreeShipping(
      quote({ subtotalCents: 8900, discountCents: 500, discount: { code: "FIVE" }, shippingCents: 0 }),
      7500,
      false,
      money,
    ),
    null,
  );
  // express is never free: over the line it costs its price less standard's ($11.00), under it the full $19.99. The code adds the
  // difference, and the line says express would cost $11.00, never that shipping would be free
  const expressLost = { ...lost, shippingCents: 1999, shippingOption: express, shippingOptions: options };
  assert.equal(
    codeLosesFreeShipping(expressLost, 7500, false, money),
    "With this code your items come to $74.00, under the $75.00 for free shipping: the code takes off $5.00, and shipping is $19.99 instead of $11.00.",
  );
  // express with goods still over the line after the code: it costs $11.00 either way, so nothing to say
  assert.equal(
    codeLosesFreeShipping(
      quote({
        subtotalCents: 8900,
        discountCents: 500,
        discount: { code: "FIVE" },
        shippingCents: 1100,
        shippingOption: express,
        shippingOptions: options,
      }),
      7500,
      false,
      money,
    ),
    null,
  );
  // no code, a pickup order, no quote yet
  assert.equal(codeLosesFreeShipping(quote({ subtotalCents: 7400 }), 7500, false, money), null);
  assert.equal(codeLosesFreeShipping(lost, 7500, true, money), null);
  assert.equal(codeLosesFreeShipping(null, 7500, false, money), null);
});

const memoryStorage = () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  return store;
};
const CART = "spinhobby-cart-v3";
const paidLines = JSON.stringify([{ variationId: "v1", quantity: 1 }]);

test("the error screen's order: remembered for a few minutes, then forgotten; nothing without storage", () => {
  const store = memoryStorage();
  assert.equal(recentPlacedOrder(), null);
  rememberPlacedOrder(146, true, 1_000);
  assert.equal(recentPlacedOrder(1_000 + 60_000), 146);
  assert.equal(recentPlacedOrder(1_000 + RECENT_ORDER_MS + 1), null);
  store.set("spinhobby-last-order", "not json");
  assert.equal(recentPlacedOrder(2_000), null);
  delete globalThis.localStorage;
  assert.equal(recentPlacedOrder(), null);
  assert.doesNotThrow(() => rememberPlacedOrder(1));
  assert.doesNotThrow(() => clearPlacedOrder());
});

test("a cart with lines means the general card: the order card is only for right after paying", () => {
  const store = memoryStorage();
  // a second purchase under way: the cart holds new lines (also an old record that never saw the cart)
  store.set(CART, paidLines);
  store.set("spinhobby-last-order", JSON.stringify({ orderId: 148, at: 1_000 }));
  assert.equal(recentPlacedOrder(1_000 + 60_000), null);
  // paid from the cart, then the cart filled again
  store.set(CART, paidLines);
  rememberPlacedOrder(149, true, 1_000);
  store.set(CART, "[]");
  assert.equal(recentPlacedOrder(2_000), 149, "the cart emptied after paying: the order card");
  store.set(CART, JSON.stringify([{ variationId: "v2", quantity: 1 }]));
  assert.equal(recentPlacedOrder(2_000), null, "a new line in the cart: the general card");
  // the page broke while showing the confirmation, before the emptied cart was saved: those lines are the order's
  store.set(CART, paidLines);
  rememberPlacedOrder(150, true, 1_000);
  assert.equal(recentPlacedOrder(2_000), 150);
  // "Buy now" leaves the cart as it was: its lines say nothing about that order
  rememberPlacedOrder(151, false, 1_000);
  store.set(CART, JSON.stringify([{ variationId: "v3", quantity: 2 }]));
  assert.equal(recentPlacedOrder(2_000), 151);
  // a new purchase or payment starts: forgotten
  clearPlacedOrder();
  assert.equal(recentPlacedOrder(2_000), null);
  delete globalThis.localStorage;
});

test("the error screen's record holds no copy of the cart, and is removed once it is read too old", () => {
  const store = memoryStorage();
  const cart = JSON.stringify([{ variationId: "v1", name: "Eva Blu-ray", unitPriceCents: 4400, quantity: 1 }]);
  store.set(CART, cart);
  rememberPlacedOrder(152, true, 1_000);
  const saved = store.get("spinhobby-last-order");
  assert.ok(!saved.includes("Eva Blu-ray") && !saved.includes("4400") && !saved.includes("v1"), saved);
  assert.ok(saved.length < 120, "a small fingerprint, not a copy");
  // the cart as paid (not yet emptied), then emptied: still the order card; refilled: the general card
  assert.equal(recentPlacedOrder(1_000 + 60_000), 152);
  store.set(CART, "[]");
  assert.equal(recentPlacedOrder(1_000 + 60_000), 152);
  store.set(CART, JSON.stringify([{ variationId: "v2", quantity: 1 }]));
  assert.equal(recentPlacedOrder(1_000 + 60_000), null);
  assert.ok(store.has("spinhobby-last-order"), "a refilled cart only hides the card for now");
  // eleven minutes on: forgotten, and the entry is gone
  store.set(CART, "[]");
  assert.equal(recentPlacedOrder(1_000 + 11 * 60_000), null);
  assert.equal(store.has("spinhobby-last-order"), false);
  // an unreadable entry goes too
  store.set("spinhobby-last-order", "not json");
  assert.equal(recentPlacedOrder(2_000), null);
  assert.equal(store.has("spinhobby-last-order"), false);
  delete globalThis.localStorage;
});

// The API's refusals at payment as src/lib/api.ts throws them: the message, the status and the server's answer.
const refusal = (status, code, message = "refused") =>
  Object.assign(new Error(message), { status, payload: { success: false, error: message, code } });

test("a refusal at payment asks for the totals again only when the item or the code behind them moved", () => {
  // the item sold a moment ago (also a retry refused because it sold), or a checkout that ran out of time
  assert.equal(totalsMovedBy(refusal(409, "ORDER_EXPIRED", "Sorry, an item in your order has just sold.")), true);
  // a single-use code another buyer used up while this one paid
  assert.equal(totalsMovedBy(refusal(409, "DISCOUNT_USED_UP", "The code RACE1 has just been used up.")), true);
  // PayPal or the card refused: the item and the code are freed for this buyer, the totals on screen stand
  assert.equal(totalsMovedBy(refusal(402, "PAYMENT_DECLINED")), false);
  // still checking an earlier attempt: the order keeps its hold and the buyer is asked not to pay again yet
  assert.equal(totalsMovedBy(refusal(504, "PAYMENT_UNCONFIRMED")), false);
  // the cart changed before the order was made: that answer carries the new quote itself (Checkout.tsx takes it)
  assert.equal(totalsMovedBy(refusal(409, "CART_CHANGED")), false);
  // no answer from the server at all, a wallet sheet closed, nothing thrown
  assert.equal(totalsMovedBy(Object.assign(new Error("Can't reach the shop server."), { status: 0 })), false);
  assert.equal(totalsMovedBy(new Error("closed")), false);
  assert.equal(totalsMovedBy(null), false);
  assert.equal(totalsMovedBy(undefined), false);
});

test("while the buyer's own earlier payment is being checked, they are told so, never that their item sold or their code is gone", () => {
  // the words of spin-hobby-server src/modules/orders/own-hold.ts (OWN_CHECKING_MESSAGE), sent as the quote's paymentChecking
  const checking =
    "We're still checking whether your earlier payment for this order went through. Please don't pay again yet: if it did, we'll email your receipt; if it didn't, you won't be charged and you can check out again in a few minutes.";
  const fresh = quote({ paymentChecking: checking, discountCents: 500, discount: { code: "RACE1" }, totalCents: 5039 });
  assert.equal(changedReason({ discountCode: "race1" }, withCode, fresh, money), checking);
  // even if the same answer also carried a warning or lost the code, the buyer hears only that their payment is being checked
  const odd = quote({
    paymentChecking: checking,
    warnings: [{ message: "Sorry, this item sold out." }],
    discountMessage: "That code has been used up.",
  });
  const said = changedReason({ discountCode: "race1" }, withCode, odd, money);
  assert.equal(said, checking);
  assert.doesNotMatch(said, /sold or changed|used up|taken off/);
  // an answer without it (older APIs, or nothing being checked) reads as before
  assert.equal(changedReason({ discountCode: "race1" }, withCode, { ...withCode, paymentChecking: null }, money), null);
});
