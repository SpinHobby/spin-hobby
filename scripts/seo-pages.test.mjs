// Tests for what the prebuilt product pages (scripts/generate-seo.mjs) tell search engines, against the app's own sources.
// Run with `npm run test:seo`.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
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

/** Runs the build step in a folder of its own, against a stand-in API giving these products and categories; returns a page reader.
 *  `config` is its store settings (none: the API does not answer that question). `appEnv` is VITE_APP_ENV: "staging" for the staging site's build, else the live site's. */
async function buildSite(t, { products, categories = [], appEnv = "", config }) {
  const answers = {
    "/products/feed": { items: products },
    "/products": { items: products },
    "/homepage": { categories },
    ...(config ? { "/checkout/config": config } : {}),
  };
  const api = createServer((req, res) => {
    const answer = answers[req.url.split("?")[0]];
    res.writeHead(answer ? 200 : 404, { "Content-Type": "application/json" }).end(JSON.stringify(answer ?? {}));
  });
  await new Promise((done) => api.listen(0, "127.0.0.1", done));
  const folder = mkdtempSync(join(tmpdir(), "seo-pages-"));
  t.after(() => {
    api.close();
    rmSync(folder, { recursive: true, force: true });
  });
  mkdirSync(join(folder, "dist"));
  mkdirSync(join(folder, "src/seo"), { recursive: true });
  for (const [from, to] of [
    ["../index.html", "dist/index.html"],
    ["../src/seo/sections.json", "src/seo/sections.json"],
  ])
    writeFileSync(join(folder, to), readFileSync(new URL(from, import.meta.url)));
  const build = spawn(process.execPath, [fileURLToPath(new URL("./generate-seo.mjs", import.meta.url))], {
    cwd: folder,
    env: { ...process.env, VITE_API_URL: `http://127.0.0.1:${api.address().port}`, VITE_APP_ENV: appEnv, VITE_SITE_URL: "", CONTEXT: "" },
    stdio: "ignore",
  });
  assert.equal(await new Promise((done) => build.on("close", done)), 0);
  const page = (path) => {
    const html = page.html(path);
    const text = (pattern) => pattern.exec(html)[1].replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    return {
      title: text(/<title>(.*?)<\/title>/s),
      description: text(/<meta name="description" content="([^"]*)"/),
      canonical: text(/<link rel="canonical" href="([^"]*)"/),
      intro: text(/<\/h1><p>(.*?)<\/p>/s),
    };
  };
  page.html = (path) => readFileSync(join(folder, "dist", `${path}.html`), "utf8");
  page.exists = (path) => existsSync(join(folder, "dist", `${path}.html`));
  page.sitemap = () => readFileSync(join(folder, "dist", "sitemap.xml"), "utf8");
  return page;
}

// src/v3/storefront/landing.spec.ts expects the same titles and descriptions of the app.
test("a series page has its Japanese title in its text, and in its title when it fits", async (t) => {
  const page = await buildSite(t, {
    products: [
      { ...product, id: "A1", series: "Jujutsu Kaisen", seriesJapanese: "呪術廻戦" },
      { ...product, id: "A2", series: "Frieren: Beyond Journey's End", seriesJapanese: "葬送のフリーレン" },
      { ...product, id: "A3", series: "Vocaloid", seriesJapanese: null },
    ],
  });
  const short = page("/series/jujutsu-kaisen");
  assert.equal(short.title, "Jujutsu Kaisen Merch & Figures in Canada | 呪術廻戦 | Spin Hobby");
  assert.equal(
    short.description,
    "Official Jujutsu Kaisen (呪術廻戦) figures, plushies and goods at Spin Hobby, a Canadian anime shop. Authentic and licensed, free shipping over $75.",
  );
  assert.match(short.intro, /^Official Jujutsu Kaisen \(呪術廻戦\) merchandise, /);

  const long = page("/series/frieren-beyond-journey-s-end");
  assert.equal(long.title, "Frieren: Beyond Journey's End Merch & Figures in Canada | Spin Hobby");
  assert.match(long.description, /\(葬送のフリーレン\)/);
  assert.match(long.intro, /\(葬送のフリーレン\)/);

  assert.equal(page("/series/vocaloid").title, "Vocaloid Merch & Figures in Canada | Spin Hobby");
});

test("an API that sends no Japanese names still builds, with the English copy", async (t) => {
  const page = await buildSite(t, { products: [{ ...product, series: "Vocaloid" }] });
  assert.deepEqual(page("/series/vocaloid"), {
    title: "Vocaloid Merch & Figures in Canada | Spin Hobby",
    description:
      "Official Vocaloid figures, plushies and goods at Spin Hobby, a Canadian anime shop. Authentic and licensed, free shipping over $75.",
    canonical: "https://spinhobby.com/series/vocaloid",
    intro:
      "Official Vocaloid merchandise, authentic and officially licensed, priced in Canadian dollars and shipped across Canada and the US.",
  });
});

test("with a free-shipping amount of 0 no page promises free shipping, and no product ships free", async (t) => {
  const page = await buildSite(t, {
    products: [{ ...product, series: "Vocaloid" }],
    categories: [{ id: "mini", name: "Tiny Things", parentId: null }],
    config: { shippingStandardCents: 899, shippingExpressCents: 1999, freeShippingThresholdCents: 0 },
  });
  const paths = ["/figures", "/about", "/support", "/series/vocaloid", "/category/tiny-things", "/product/prz1-figure-re-zero-rem"];
  for (const path of paths.filter((p) => page.exists(p))) {
    assert.doesNotMatch(page.html(path), /free shipping|ship free|shipping is free|\{freeShipping\}/i, path);
    assert.match(page(path).description, /\.$/, path);
  }
  assert.ok(paths.filter((p) => page.exists(p)).length >= 5);
  assert.match(page.html("/support"), /Standard shipping is \$8\.99 and express is \$19\.99\. All prices are in CAD\./);
});

test("the help page says nothing of free shipping when the shop's amounts could not be read", async (t) => {
  const page = await buildSite(t, { products: [product] });
  assert.match(page.html("/support"), /Shipping costs are shown in your cart before you pay\./);
  assert.doesNotMatch(page.html("/support"), /ship free/i);
});

test("a category uses its own copy, any other the general pattern, and a section's twin points to the section", async (t) => {
  const { categories } = JSON.parse(readFileSync(new URL("../src/seo/sections.json", import.meta.url), "utf8"));
  const written = categories.find((c) => c.path === "/category/figures-scale-figures");
  const page = await buildSite(t, {
    products: [product],
    categories: [
      { id: "fig", name: "Figures", parentId: null },
      { id: "scale", name: "Scale Figures", parentId: "fig" },
      { id: "mini", name: "Tiny Things", parentId: "fig" },
    ],
  });
  assert.deepEqual(page(written.path), {
    title: written.title,
    description: written.description.replace("{freeShipping}", "$75"),
    canonical: `https://spinhobby.com${written.path}`,
    intro: written.intro,
  });
  assert.deepEqual(page("/category/figures-tiny-things"), {
    title: "Tiny Things | Authentic Anime Tiny Things in Canada | Spin Hobby",
    description:
      "Shop authentic, officially licensed anime tiny things at Spin Hobby, a Canadian anime shop. Shipped across Canada & the US, free shipping over $75.",
    canonical: "https://spinhobby.com/category/figures-tiny-things",
    intro:
      "Authentic, officially licensed tiny things from your favourite anime and games, priced in Canadian dollars and shipped with tracking across Canada and the US.",
  });
  assert.equal(page("/category/figures").canonical, "https://spinhobby.com/figures");
});

// Flag "organizerPage": what each site's build should do is read from src/features.ts, so turning the flag on for the live site
// doesn't break these.
const organizerFlag = /organizerPage: \{ local: \w+, staging: (\w+), production: (\w+) \}/.exec(
  readFileSync(new URL("../src/features.ts", import.meta.url), "utf8"),
);
for (const { site, appEnv, on, address } of [
  { site: "staging", appEnv: "staging", on: organizerFlag[1] === "true", address: "https://spin-hobby-staging.netlify.app" },
  { site: "live", appEnv: "", on: organizerFlag[2] === "true", address: "https://spinhobby.com" },
])
  test(`${site} site, organizerPage ${on ? "on" : "off"}: /organizers is built and in the sitemap only while on`, async (t) => {
    const page = await buildSite(t, { products: [product], appEnv });
    // the other help pages are there either way
    assert.equal(page.exists("/sold"), true);
    assert.ok(page.sitemap().includes(`<loc>${address}/sold</loc>`));

    assert.equal(page.exists("/organizers"), on);
    assert.equal(page.sitemap().includes("/organizers"), on);
    if (!on) return;
    assert.ok(page.sitemap().includes(`<loc>${address}/organizers</loc>`));
    const { title, description, canonical, intro } = page("/organizers");
    assert.equal(title, "For event organizers | Spin Hobby");
    assert.equal(canonical, `${address}/organizers`);
    assert.match(intro, /^We are a shop in Calgary, Alberta\. /);
    // the rest of its text: the shop's sections, the events and sold pages, and how to write to us
    const html = page.html("/organizers");
    const { sections } = JSON.parse(readFileSync(new URL("../src/seo/sections.json", import.meta.url), "utf8"));
    for (const path of [...sections.map((s) => s.path), "/events", "/sold"]) assert.ok(html.includes(`<a href="${path}">`), path);
    assert.match(html, /<h2>Talk to us<\/h2><p>[^<]+@[^<]+<\/p>/);
    // the app sets the same title and description when it starts
    const app = readFileSync(new URL("../src/v3/organizers/Organizers.tsx", import.meta.url), "utf8");
    assert.ok(app.includes(`title: "${title}"`));
    assert.ok(app.includes(`"${description}"`));
  });
