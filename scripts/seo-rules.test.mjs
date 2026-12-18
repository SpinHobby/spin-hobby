// Tests for scripts/seo-rules.mjs, the hosting rules the build adds to _redirects. Run with `npm run test:seo`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { notFoundRules, withRules } from "./seo-rules.mjs";

const pathOf = (p) => `/product/${p.id}/${p.slug}`;
const products = [{ id: "AB12", slug: "rem-figure" }];
const redirects = "/assets/*  /app.html  404\n/* /app.html 200\n";

test("a product's other addresses move to its one address", () => {
  const rules = notFoundRules(products, [], pathOf);
  for (const from of ["/product/ab12", "/product/AB12"]) {
    assert.ok(rules.includes(`${from}  /product/AB12/rem-figure  301`));
    assert.ok(rules.includes(`${from}/*  /product/AB12/rem-figure  301`));
  }
});

test("a product with no page at build time is left to the app, never sent to a 404", () => {
  const rules = notFoundRules(products, [{ slug: "figures" }], pathOf);
  assert.ok(!rules.some((r) => r.startsWith("/product/*")));
  assert.ok(!rules.some((r) => r.includes("/product/") && r.endsWith(" 404")));
});

test("unknown series and categories are not found, but only when the build read them", () => {
  assert.deepEqual(notFoundRules(products, [{ slug: "figures" }], pathOf).slice(-2), [
    "/series/*  /404.html  404",
    "/category/*  /404.html  404",
  ]);
  assert.deepEqual(notFoundRules([], [], pathOf), []);
  assert.ok(!notFoundRules(products, [], pathOf).includes("/category/*  /404.html  404"));
  assert.ok(!notFoundRules([], [{ slug: "figures" }], pathOf).includes("/series/*  /404.html  404"));
});

test("the rules go just before the catch-all, after any rule above it", () => {
  const lines = withRules(redirects, ["/series/*  /404.html  404"]).split("\n");
  const at = (s) => lines.findIndex((l) => l === s);
  assert.ok(at("/assets/*  /app.html  404") < at("/series/*  /404.html  404"));
  assert.ok(at("/series/*  /404.html  404") < at("/* /app.html 200"));
});

test("without a catch-all the rules go at the end", () => {
  assert.equal(withRules("/a /b 301", ["/series/*  /404.html  404"]).split("\n")[2], "/series/*  /404.html  404");
});

test("running twice leaves one block", () => {
  const once = withRules(redirects, ["/series/*  /404.html  404"]);
  assert.equal(withRules(once, ["/series/*  /404.html  404"]), once);
  assert.equal(withRules(once, []), redirects);
});

test("no rules, no change", () => {
  assert.equal(withRules(redirects, []), redirects);
});
