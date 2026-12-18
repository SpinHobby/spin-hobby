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
  ["Miku figure", null, "Box damaged", "used", "junk or damaged"],
  ["Denpa Onna nendroid missing part", null, null, "used", "junk or damaged"],
  // the most serious rule wins: junk and no box together is reported as junk
  ["[Figure] Evangelion <Asuka>", "Junk Figure", "No Box", "used", "junk or damaged"],
  // new stock, including wording that only looks like a condition
  ["Frieren Pop Up Parade", "Prize Figures", "Sealed in its original box.", "new", null],
  ["Acrylic stand", "Acrylic Stand", "Can be used as a phone stand.", "new", null],
  ["Scale figure", null, "Box never opened, never used.", "new", null],
  ["Sealed figure", null, "Unopened, no damage.", "new", null],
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
});

test("the category path counts too", () => {
  assert.equal(itemCondition({ name: "Rem", categoryPath: "Figures › Open Box" }).condition, "used");
});

test("missing fields are fine", () => {
  assert.equal(itemCondition({}).condition, "new");
  assert.equal(itemCondition({ name: null, description: null }).condition, "new");
});
