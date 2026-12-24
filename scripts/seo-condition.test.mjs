// Tests for src/seo/condition.js, the one rule that decides what condition Google is told an item is in.
// Run with `npm run test:seo` (Node's own test runner; the website has no other test setup).
import { test } from "node:test";
import assert from "node:assert/strict";
import { itemCondition } from "../src/seo/condition.js";

const cases = [
  // [name, category, description, expected Google condition, rule]
  ["[Figure] Kantai Collection<Kashima>", "Figures - Open Box", "Open box", "used", "open box"],
  ["Hanayome open box", null, null, "used", "open box"],
  ["[Figure] THE IDOLM@STER CINDERELLA GIRLS<Ranko Kanzaki>", "Figure", "Opened Box", "used", "open box"],
  ["No Box Figures", "Non Box Figure", null, "used", "no box"],
  ["[Figure] Evangelion <Ayanami Rei> No box", "Figures", null, "used", "no box"],
  ["[TCG Play Mat] Hololive <Pekora>", "TCG Suply", "Used : Pekora Birth Day 2022", "used", "used"],
  ["Pre-owned Nendoroid", null, null, "used", "used"],
  ["[Figure] Drifters <Nasuno Yoichi>", "Junk Figure", null, "used", "junk or damaged"],
  // a damaged box alone is "box damaged" (UsedCondition): never new, but the piece itself is not called damaged
  ["Miku figure", null, "Box damaged", "used", "box damaged"],
  ["[Figure] Re:ZERO <Rem>", "Prize Figures", "The box is dented", "used", "box damaged"],
  ["Rem figure", null, "Damage on the box", "used", "box damaged"],
  ["Rem figure", null, "Box slightly crushed", "used", "box damaged"],
  ["Rem figure", null, "Figure damaged, box damaged too", "used", "junk or damaged"],
  // packaging missing, in its other spellings
  ["Rem figure w/o box", null, null, "used", "no box"],
  ["Rem figure", null, "Comes without the box.", "used", "no box"],
  ["Rem figure box-less", null, null, "used", "no box"],
  ["Loose Nendoroid", null, null, "used", "no box"],
  ["Rem figure", null, "Out of the box once for photos", "used", "open box"],
  // used, in its other spellings
  ["Pre-loved Nendoroid", null, null, "used", "used"],
  ["Rem figure", null, "Like new", "used", "used"],
  ["Rem figure", null, "Displayed only", "used", "used"],
  ["Rem figure", null, "Used for display", "used", "used"],
  ["Rem figure", null, "Used to be on display at the shop", "used", "used"],
  ["中古 フィギュア", null, null, "used", "used"],
  ["Denpa Onna nendroid missing part", null, null, "used", "junk or damaged"],
  // the most serious rule wins: junk and no box together is reported as junk
  ["[Figure] Evangelion <Asuka>", "Junk Figure", "No Box", "used", "junk or damaged"],
  // new stock, including wording that only looks like a condition
  ["Frieren Pop Up Parade", "Prize Figures", "Sealed in its original box.", "new", null],
  ["Acrylic stand", "Acrylic Stand", "Can be used as a phone stand.", "new", null],
  ["Scale figure", null, "Box never opened, never used.", "new", null],
  ["Sealed figure", null, "Unopened, no damage.", "new", null],
  ["Sealed figure", null, "Never been used, not opened.", "new", null],
  ["Sealed figure", null, "No scratches or damage; the box is not damaged.", "new", null],
  ["Amused Miku plush", null, "A focused smile.", "new", null],
];

for (const [name, category, description, condition, rule] of cases) {
  test(`${name} (${category ?? "no category"}; ${description ?? "no description"}) is ${condition}`, () => {
    const c = itemCondition({ name, category, description });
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
