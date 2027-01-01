// Tests for scripts/check-release.mjs, the check run after a release: a small local site that is right, and then wrong in one way per
// test, which the check with that name must catch. Run with `npm run test:seo`.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { checkRelease, disallowed, siteHeaders, xmlProblem } from "./check-release.mjs";

const SECTIONS = JSON.parse(readFileSync(new URL("../src/seo/sections.json", import.meta.url), "utf8")).sections.map((s) => s.path);
const SITE = "https://spinhobby.com"; // the addresses a build writes, whatever computer serves it
const SCRIPT = "/assets/build/index-AbC123.js";
const HTML = { "content-type": "text/html; charset=utf-8", "cache-control": "public,max-age=0,must-revalidate", ...siteHeaders() };
const XML = { "content-type": "application/xml", "cache-control": "public,max-age=0,must-revalidate" };
const YEAR = { "content-type": "application/javascript", "cache-control": "public, max-age=31536000, immutable" };

const app = (head = "") =>
  `<!DOCTYPE html><html><head><title>Spin Hobby</title>${head}<script type="module" crossorigin src="${SCRIPT}"></script></head><body></body></html>`;
const written = (path, head = "") => app(`<link rel="canonical" href="${SITE}${path}" />${head}`);
const productPage = (path, price) =>
  written(
    path,
    `<script type="application/ld+json">${JSON.stringify({ "@type": "Product", offers: { price } })}</script><script type="application/ld+json">{"@type":"BreadcrumbList"}</script>`,
  );
const feedItem = ({
  id,
  price = "20.00 CAD",
  sale,
  photo = "https://photos.example/a.jpg",
  availability = "in_stock",
  condition = "new",
}) =>
  `<item><g:id>${id}</g:id><g:title>Figures &amp; more</g:title><g:link>${SITE}/product/${id}/name</g:link>` +
  (photo ? `<g:image_link>${photo}</g:image_link>` : "") +
  (availability ? `<g:availability>${availability}</g:availability>` : "") +
  `<g:price>${price}</g:price>${sale ? `<g:sale_price>${sale}</g:sale_price>` : ""}` +
  (condition ? `<g:condition>${condition}</g:condition>` : "") +
  `<g:shipping><g:country>CA</g:country><g:price>8.99 CAD</g:price></g:shipping></item>`;
const feedOf = (items) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>${items.join("\n")}</channel></rss>\n`;
const sitemapOf = (paths) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `<url><loc>${SITE}${p}</loc></url>`).join("\n")}\n</urlset>\n`;

const IDS = Array.from({ length: 45 }, (_, i) => `item-${i}`);
const WRITTEN = ["/", "/events", "/sold", "/support", "/legal/terms", ...SECTIONS, "/category/figures"];
const PRODUCTS = IDS.map((id) => `/product/${id}/name`);

/** A site with nothing wrong: { address path: { status, headers, body } }; any other path under /assets/ is a 404, any other the app. */
function rightSite() {
  const site = Object.fromEntries(WRITTEN.map((path) => [path, { headers: HTML, body: written(path) }]));
  for (const path of PRODUCTS) site[path] = { headers: HTML, body: productPage(path, "20.00") };
  return Object.assign(site, {
    missingAsset: { status: 404, headers: HTML, body: app() },
    "/app.html": { headers: HTML, body: app() },
    [SCRIPT]: { headers: YEAR, body: 'report({release:"1a2b3c4"})' },
    "/assets/mascot/clover.png": {
      headers: { "content-type": "image/png", "cache-control": "public,max-age=0,must-revalidate" },
      body: "x",
    },
    "/.well-known/apple-developer-merchantid-domain-association": { headers: { "content-type": "text/plain" }, body: "7B22707370" },
    "/robots.txt": {
      headers: { "content-type": "text/plain" },
      body: `User-agent: *\nDisallow: /admin\nDisallow: /checkout\n\nSitemap: ${SITE}/sitemap.xml\n`,
    },
    "/sitemap.xml": { headers: XML, body: sitemapOf([...WRITTEN, ...PRODUCTS]) },
    "/google-shopping.xml": { headers: XML, body: feedOf(IDS.map((id) => feedItem({ id }))) },
  });
}

let server;
let base;
let site;
let asked;
/** Set by a test that needs to see or hold up every answer: called before each one. */
let onAsk;

before(async () => {
  server = createServer(async (req, res) => {
    asked.push(`${req.method} ${req.url}`);
    await onAsk?.(req, res);
    if (res.destroyed) return;
    const a = site[req.url] ?? (req.url.startsWith("/assets/") ? site.missingAsset : { headers: HTML, body: app() });
    res.writeHead(a.status ?? 200, a.headers);
    res.end(req.method === "HEAD" ? "" : a.body);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  site = rightSite();
  asked = [];
  onAsk = undefined;
});

const check = (options) => checkRelease(base, { retryAfterMs: 0, ...options });
const named = (results, state) => results.filter((r) => r.state === state).map((r) => r.name);
/** Exactly these checks fail, and the first one's reason matches. */
async function fails(names, reason, options) {
  const { results } = await check(options);
  assert.deepEqual(named(results, "fail"), [names].flat());
  assert.match(results.find((r) => r.state === "fail").note, reason);
}

test("a right site passes every check, says its release, and is only read", async () => {
  const { results, release } = await check();
  assert.deepEqual(
    results.filter((r) => r.state !== "pass"),
    [],
  );
  assert.ok(results.length >= 20);
  assert.equal(release, "1a2b3c4");
  assert.ok(asked.every((a) => /^(GET|HEAD) /.test(a)));
  // 20 products spread over the whole list, each address asked once
  assert.equal(new Set(asked.filter((a) => a.startsWith("GET /product/"))).size, 20);
  assert.equal(asked.length, new Set(asked).size);
  assert.match(results.find((r) => r.name === "product pages agree with the feed").note, /^20 of 45 read, 20 compared$/);
});

test("a build that does not say its release leaves that line out", async () => {
  site[SCRIPT].body = "report({release:void 0})";
  assert.equal((await check()).release, null);
});

for (const path of ["/", "/events", "/sold", "/support", "/legal/terms", "/order-status", "/checkout"])
  test(`page ${path}: an error answer is caught`, async () => {
    site[path] = { status: 500, headers: HTML, body: app() };
    const { results } = await check();
    assert.ok(named(results, "fail").includes(`page ${path}`));
  });

test("a page without a title, or the plain app where the build should have written a page, is caught", async () => {
  site["/support"].body = written("/support").replace("<title>Spin Hobby</title>", "<title></title>");
  await fails("page /support", /no title/);
  site["/support"].body = app();
  await fails("page /support", /wrote no page/);
});

test("a section page that leads elsewhere is caught", async () => {
  site["/new-arrivals"] = { status: 301, headers: { location: "/" }, body: "" };
  await fails("section pages", /\/new-arrivals answered 301 \(to \/\)/);
});

test("a category page and a product page that are missing are caught", async () => {
  site["/category/figures"] = { status: 404, headers: HTML, body: app() };
  await fails("a category page", /\/category\/figures answered 404/);
  site = rightSite();
  site[PRODUCTS[0]] = { status: 404, headers: HTML, body: app() };
  await fails(["a product page", "product pages agree with the feed"], /answered 404/);
});

test("a built script that is missing, short-lived or a page is caught", async () => {
  const name = "built script is kept for a year";
  site[SCRIPT].headers = { ...YEAR, "cache-control": "public,max-age=0,must-revalidate" };
  await fails(name, /not kept for a year/);
  site[SCRIPT] = { headers: { ...YEAR, "content-type": "text/html" }, body: app() };
  await fails(name, /not a script/);
  delete site[SCRIPT];
  await fails(name, /answered 404/);
});

test("the app's page under the name of a missing built file is caught", async () => {
  site.missingAsset = { headers: HTML, body: app() };
  await fails("missing built file is a 404", /answered 200, not 404/);
});

test("a page, app.html or a mascot picture that browsers may keep is caught", async () => {
  for (const path of ["/", "/app.html", "/assets/mascot/clover.png"]) {
    site = rightSite();
    site[path].headers = { ...site[path].headers, "cache-control": "public, max-age=3600" };
    await fails(`${path} is checked for a newer copy every time`, /may keep it \(Cache-Control: public, max-age=3600\)/);
    const rest = { ...site[path].headers };
    delete rest["cache-control"];
    site[path].headers = rest;
    await fails(`${path} is checked for a newer copy every time`, /Cache-Control: none/);
  }
});

test("each security header of netlify.toml is missed when it is not there or says something else", async () => {
  const names = Object.keys(siteHeaders());
  assert.ok(names.includes("X-Frame-Options") && names.includes("Permissions-Policy") && names.length >= 6);
  for (const name of names) {
    const rest = { ...HTML };
    delete rest[name];
    site["/"].headers = rest;
    await fails("security headers", new RegExp(`${name} is missing`));
  }
  site["/"].headers = { ...HTML, "X-Frame-Options": "ALLOWALL" };
  await fails("security headers", /X-Frame-Options is ALLOWALL/);
});

test("the app's page instead of Apple Pay's domain file is caught", async () => {
  delete site["/.well-known/apple-developer-merchantid-domain-association"];
  await fails("Apple Pay's domain file", /app's page/);
});

test("a live site closed to search engines is caught, by robots.txt, the header or the page", async () => {
  const name = "open to search engines";
  site["/robots.txt"].body = "User-agent: *\nDisallow: /\n";
  await fails(name, /asked to leave/);
  site = rightSite();
  site["/"].headers = { ...HTML, "X-Robots-Tag": "noindex, nofollow" };
  await fails(name, /header says noindex/);
  site = rightSite();
  site["/"].body = written("/", '<meta name="robots" content="noindex" />');
  await fails(name, /home page says noindex/);
  site = rightSite();
  delete site["/robots.txt"]; // the app's page comes instead
  await fails(name, /not a robots file/);
});

test("a staging site must be closed to search engines, by robots.txt and by the header", async () => {
  const name = "closed to search engines";
  await fails(name, /robots\.txt does not say/, { closed: true });
  site["/robots.txt"].body = "User-agent: *\nDisallow: /\n";
  await fails(name, /X-Robots-Tag: noindex header is missing/, { closed: true });
  site["/"].headers = { ...HTML, "X-Robots-Tag": "noindex, nofollow" };
  assert.deepEqual(named((await check({ closed: true })).results, "fail"), []);
});

test("a sitemap that is cut short, empty or another site's is caught", async () => {
  const whole = site["/sitemap.xml"].body;
  site["/sitemap.xml"].body = whole.slice(0, whole.length / 2);
  const { results } = await check();
  assert.ok(named(results, "fail").includes("sitemap.xml"));
  site["/sitemap.xml"].body = sitemapOf([]);
  assert.match((await check()).results.find((r) => r.name === "sitemap.xml").note, /lists no pages/);
  site["/sitemap.xml"].body = whole; // spinhobby.com's addresses, on a site that says it is the live one at another address
  await fails("sitemap.xml", /another site/, { live: true, otherAddresses: [] });
});

test("a feed with a price of 0, or without a photo, an availability or a condition, is caught", async () => {
  const name = "google-shopping.xml";
  const others = IDS.slice(1).map((id) => feedItem({ id }));
  const withFirst = (item) => (site["/google-shopping.xml"].body = feedOf([feedItem({ id: "item-0", ...item }), ...others]));
  // item-0 is among the sampled pages too, which then disagree with it about the price
  for (const price of [{ price: "0.00 CAD" }, { sale: "0.00 CAD" }]) {
    withFirst(price);
    await fails([name, "product pages agree with the feed"], /item-0: no price above 0/);
  }
  withFirst({ photo: null });
  await fails(name, /item-0: no photo/);
  withFirst({ availability: null });
  await fails(name, /item-0: no availability/);
  withFirst({ condition: "nearly new" });
  await fails(name, /item-0: no condition/);
  site["/google-shopping.xml"].body = feedOf(others).replace("&amp;", "&");
  const { results } = await check();
  assert.match(results.find((r) => r.name === name).note, /bare "&"/);
});

test("a product page whose price is not the feed's, or that has no product data, is caught; a sale price is what counts", async () => {
  const name = "product pages agree with the feed";
  site[PRODUCTS[0]].body = productPage(PRODUCTS[0], "25.00");
  await fails(name, /\/product\/item-0\/name says \$25, the feed \$20/);
  site["/google-shopping.xml"].body = feedOf(
    IDS.map((id) => feedItem(id === "item-0" ? { id, price: "30.00 CAD", sale: "25.00 CAD" } : { id })),
  );
  assert.deepEqual(named((await check()).results, "fail"), []);
  site[PRODUCTS[0]].body = written(PRODUCTS[0]);
  await fails(name, /no product data/);
});

test("a copy with no products skips what needs them; the live site without products fails", async () => {
  site["/sitemap.xml"].body = sitemapOf(WRITTEN.filter((p) => !p.startsWith("/category/")));
  site["/google-shopping.xml"].body = feedOf([]);
  const { results } = await check();
  assert.deepEqual(named(results, "fail"), []);
  const need = ["a category page", "a product page", "google-shopping.xml", "product pages agree with the feed"];
  assert.deepEqual(named(results, "skip"), need);
  const asLive = await check({ live: true, otherAddresses: [] });
  for (const name of need) assert.ok(named(asLive.results, "fail").includes(name), name);
});

test("another address of the shop must lead to the same path with a 301", async () => {
  let answer = [301, `${base}/events`];
  const other = createServer((_, res) => {
    res.writeHead(answer[0], { location: answer[1] });
    res.end();
  });
  await new Promise((done) => other.listen(0, "127.0.0.1", done));
  const address = `http://127.0.0.1:${other.address().port}`;
  const options = { otherAddresses: [address] };
  try {
    assert.deepEqual(named((await check(options)).results, "fail"), []);
    answer = [302, `${base}/events`];
    await fails(`${address} leads here`, /answered 302, not 301/, options);
    answer = [301, `${base}/`];
    await fails(`${address} leads here`, /it leads to .*\/, not .*\/events/, options);
  } finally {
    other.closeAllConnections();
    await new Promise((done) => other.close(done));
  }
});

test("a check that failed during a rebuild is asked once more, and passes", async () => {
  const right = site["/support"];
  site["/support"] = { status: 503, headers: HTML, body: "" };
  let told = 0;
  const { results } = await check({
    onRetry: (n) => {
      told = n;
      site["/support"] = right;
    },
  });
  assert.equal(told, 1);
  assert.deepEqual(named(results, "fail"), []);
  assert.equal(asked.filter((a) => a === "GET /support").length, 2);
  assert.equal(asked.filter((a) => a === "GET /events").length, 1); // what had passed is not asked again
});

test("an address that does not answer in time is reported, and the rest still is", async () => {
  onAsk = (req, res) => (req.url === "/sold" ? new Promise((done) => res.on("close", done)) : undefined);
  await fails("page /sold", /did not answer within 2 seconds/, { timeoutMs: 2000 });
});

test("at most 4 requests at once", async () => {
  let now = 0;
  let most = 0;
  onAsk = async (_, res) => {
    most = Math.max(most, ++now);
    res.on("finish", () => now--);
    await new Promise((done) => setTimeout(done, 5));
  };
  await check();
  assert.equal(most, 4);
});

test("robots.txt: only what is said to every crawler counts", () => {
  assert.deepEqual(disallowed("User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin # staff\nDisallow:\n"), ["/admin"]);
  assert.deepEqual(disallowed("User-agent: A\nUser-agent: *\nDisallow: /\n"), ["/"]);
  assert.deepEqual(disallowed("User-agent: *\nUser-agent: A\nDisallow: /\n"), ["/"]);
});

test("XML that a reader would refuse is named", () => {
  assert.equal(xmlProblem('<?xml version="1.0"?><a x="1"><b/>t &amp; u<c></c></a>', "a"), null);
  assert.match(xmlProblem("<a><b></a>", "a"), /<\/a> closes <b>/);
  assert.match(xmlProblem("<a><b></b>", "a"), /<a> is never closed/);
  assert.match(xmlProblem("<a>x & y</a>", "a"), /bare "&"/);
  assert.match(xmlProblem("<a>1 < 2</a>", "a"), /broken tag/);
  assert.match(xmlProblem("<!DOCTYPE html><html></html>", "rss"), /broken tag|not <rss>/);
  assert.match(xmlProblem("<b></b>", "a"), /starts with <b>/);
  assert.match(xmlProblem("", "a"), /not XML/);
});
