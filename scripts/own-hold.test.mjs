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
const { forgetHold, holdProof, keepHold, withHold } = await import("../src/v3/checkout/ownHold.ts");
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

test("anything that isn't a token is never kept or sent", () => {
  for (const wrong of [undefined, null, "", 42, "short", `${TOKEN}x`]) keepHold(wrong);
  assert.equal(holdProof(), null);
  store.set("spin.checkoutHold", "tampered value");
  assert.equal(holdProof(), null);
});
