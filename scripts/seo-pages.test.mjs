// Tests for what the prebuilt product pages (scripts/generate-seo.mjs) tell search engines, against the app's own sources.
// Run with `npm run test:seo`.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { money, productJsonLd } from "./generate-seo.mjs";
import { SHOP_TRANSIT } from "../src/seo/shopTransit.js";

const product = {
  id: "PRZ1",
  name: "[Figure] Re:ZERO <Rem>",
  status: "in",
  priceCents: 3900,
  currency: "CAD",
  images: ["https://img/rem.jpg"],
  category: "Prize Figures",
};

test("a prebuilt product page's shipping time is the shop's Standard days (src/seo/shopTransit.js)", () => {
  const { transitTime } = productJsonLd(product).offers.shippingDetails.deliveryTime;
  assert.equal(transitTime.minValue, SHOP_TRANSIT.standard.min);
  assert.equal(transitTime.maxValue, SHOP_TRANSIT.standard.max);
  assert.equal(transitTime.unitCode, "DAY");
});

test("a price over $999.99 has a comma where people read it, and none where a search engine does", () => {
  assert.equal(money(123450), "$1,234.50");
  assert.equal(money(99999), "$999.99");
  assert.equal(productJsonLd({ ...product, priceCents: 123450 }).offers.price, "1234.50");
});

// generate-seo.mjs swaps the page title by replacing from the first "<title>" in index.html to the next "</title>". A second
// "<title>" earlier in the file, even inside a comment, makes it cut from there instead: the comment is never closed and
// every prebuilt page loses its scripts (blank pages on staging, 2026-12-22).
test("index.html names <title> exactly once, so the prebuilt pages keep their scripts", () => {
  const template = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.equal(template.split("<title>").length - 1, 1);
  assert.equal(template.split("</title>").length - 1, 1);
});
