// Tests for src/seo/condition.js, the one rule that decides what condition Google is told an item is in.
// Run with `npm run test:seo` (Node's own test runner; the website has no other test setup).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { CONDITION_RULES, itemCondition } from "../src/seo/condition.js";
import { productJsonLd } from "./generate-seo.mjs";

// The cases are in src/seo/google-rules.json, which the API's tests read too: it has a copy of these rules.
const shared = JSON.parse(readFileSync(new URL("../src/seo/google-rules.json", import.meta.url), "utf8"));

test("google-rules.json is the same file as the API has", () => {
  // Changed the file? Copy it to spin-hobby-server's src/modules/catalog/google-rules.json, then put the new value here and in
  // item-condition.spec.ts there.
  const hash = createHash("sha256").update(JSON.stringify(shared)).digest("hex");
  assert.equal(hash, "e371f60526bfa22eed48f7507e51cc351a49647fe65784da61908cc24fee293b");
});

test("the rules are those of google-rules.json, in the same order", () => {
  const rules = CONDITION_RULES.map(({ rule, label, field, stored, pattern }) => ({
    rule,
    label,
    field,
    stored,
    pattern: pattern.source,
    flags: pattern.flags,
  }));
  assert.deepEqual(rules, shared.conditionRules);
});

for (const { code, gtin, why } of shared.barcodes) {
  test(`the barcode ${code} (${why}) is sent to Google as ${gtin ?? "none"}`, () => {
    assert.equal(productJsonLd({ id: "x", name: "Rem", images: [], priceCents: 100, currency: "CAD", janCode: code }).gtin ?? null, gtin);
  });
}

for (const { name, category, categoryPath, description, condition, rule } of shared.conditionFromText) {
  test(`${name} (${category ?? categoryPath ?? "no category"}; ${description ?? "no description"}) is ${condition}`, () => {
    const c = itemCondition({ name, category, categoryPath, description });
    assert.equal(c.condition, condition);
    assert.equal(c.rule, rule);
    assert.equal(c.isNew, condition === "new");
  });
}

test("schema.org values: new, used, damaged", () => {
  assert.equal(itemCondition({ name: "Figure" }).schema, "https://schema.org/NewCondition");
  assert.equal(itemCondition({ name: "Figure open box" }).schema, "https://schema.org/UsedCondition");
  assert.equal(itemCondition({ name: "Junk figure" }).schema, "https://schema.org/DamagedCondition");
  assert.equal(itemCondition({ name: "Figure", description: "Box damaged" }).schema, "https://schema.org/UsedCondition");
});

test("the category path counts too", () => {
  assert.equal(itemCondition({ name: "Rem", categoryPath: "Figures › Open Box" }).condition, "used");
});

test("missing fields are fine", () => {
  assert.equal(itemCondition({}).condition, "new");
  assert.equal(itemCondition({ name: null, description: null }).condition, "new");
});

// What staff chose for the item and its box (Admin > Products): it decides, and the text fills in only what they left blank.
for (const { condition, boxCondition, description, google: expected, rule } of shared.conditionFromStaff) {
  test(`stored ${condition ?? "nothing"}, box ${boxCondition ?? "nothing"} (${description ?? "no description"}) is ${expected}`, () => {
    const c = itemCondition({ name: "Rem", condition, boxCondition, description });
    assert.equal(c.condition, expected);
    assert.equal(c.rule, rule);
  });
}

test("a stored condition has the schema.org value of its words", () => {
  const schema = (p) => itemCondition(p).schema.replace("https://schema.org/", "");
  assert.equal(schema({ condition: "new", boxCondition: "sealed" }), "NewCondition");
  assert.equal(schema({ condition: "like_new" }), "UsedCondition");
  assert.equal(schema({ condition: "damaged" }), "DamagedCondition");
  assert.equal(schema({ condition: "new", boxCondition: "damaged" }), "UsedCondition");
});

// The section copy (src/seo/sections.json) is shown on every section page, in the app and in the prebuilt
// page, whatever condition the items listed there are in. It must not promise new or sealed stock, since
// open-box, used and damaged items are sold in the same sections.
test("section copy never calls every item new or sealed", async () => {
  const { readFile } = await import("node:fs/promises");
  const copy = JSON.parse(await readFile(new URL("../src/seo/sections.json", import.meta.url), "utf8"));
  const texts = [];
  const walk = (v) => {
    if (typeof v === "string") texts.push(v);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(copy);
  const claims = /\b(and new|brand[- ]new|sealed|unopened|mint condition)\b|\bnew,|\bnew\./i;
  for (const t of texts) assert.doesNotMatch(t, claims, t);
});

test("a category's own copy promises no stock, price or official goods, and fits Google's results", async () => {
  const { readFile } = await import("node:fs/promises");
  const { categories } = JSON.parse(await readFile(new URL("../src/seo/sections.json", import.meta.url), "utf8"));
  assert.equal(new Set(categories.map((c) => c.path)).size, categories.length);
  for (const c of categories) {
    assert.match(c.path, /^\/category\/[a-z0-9-]+$/);
    assert.ok(c.title.length <= 60, c.title);
    for (const t of [c.title, c.description, c.intro]) assert.doesNotMatch(t, /\bofficial|in stock|every week|\bcheap|\bsale\b|\$\d/i, t);
  }
});
