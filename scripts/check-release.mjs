// After a release: is the site that is now live the one the build meant to publish?
//
//   npm run check:release -- https://spinhobby.com
//   npm run check:release -- https://spin-hobby-staging.netlify.app
//
// Reads pages, files and headers and prints one line per check; exits with 1 when one fails. It only ever asks (GET and HEAD): no
// sign-in, no form, no order. At most 4 requests at a time, each with 20 seconds to answer. A release that lands in the middle of a run
// can make a check fail on a mix of old and new files, so whatever failed is asked once more before it is reported.
//
// What is expected comes from this repository (netlify.toml, src/seo/sections.json), so run it from the released commit or a later one.
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const LIVE = "https://spinhobby.com";
/** The shop's other addresses, which must all lead to LIVE (public/_redirects). */
const OTHER_ADDRESSES = ["https://spinhobby.ca", "https://www.spinhobby.ca", "http://spinhobby.ca", "http://www.spinhobby.ca"];
const AT_ONCE = 4;
const TIMEOUT_MS = 20_000;
const SAMPLE = 20;
const MASCOT = "/assets/mascot/clover.png";
const APPLE_PAY = "/.well-known/apple-developer-merchantid-domain-association";
/** Pages the app draws itself, without a page of their own written at build time. */
const APP_PAGES = ["/order-status", "/checkout"];
const WRITTEN_PAGES = ["/", "/events", "/sold", "/support", "/legal/terms"];

const file = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8").replaceAll("\r\n", "\n");
const SECTIONS = JSON.parse(file("src/seo/sections.json")).sections.map((s) => s.path);

/** The headers netlify.toml puts on every page: { name: value }. */
export function siteHeaders(toml = file("netlify.toml")) {
  const block = /\[\[headers\]\]\s*for = "\/\*"\s*\[headers\.values\]\n((?:\s*[\w-]+ = ".*"\n?)+)/.exec(toml);
  if (!block) throw new Error('netlify.toml has no headers for "/*"');
  return Object.fromEntries([...block[1].matchAll(/^\s*([\w-]+) = "(.*)"$/gm)].map((m) => [m[1], m[2]]));
}

/** Stops a check, with the reason the person reads. */
class Wrong extends Error {}
/** Nothing to check here (a test copy with no products). */
class Skipped extends Error {}
const must = (ok, why) => {
  if (!ok) throw new Wrong(why);
};
const some = (list, n = 3) => list.slice(0, n).join("; ") + (list.length > n ? `; and ${list.length - n} more` : "");

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (xml) =>
  xml.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
    name ? (ENTITIES[name] ?? all) : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)),
  );

/** Why a text is not well-formed XML with this root element, or null when it is. Enough for the two files the build writes. */
export function xmlProblem(text, root) {
  const body = text.replace(/^\uFEFF/, "").trim();
  if (!body.startsWith("<")) return "it is not XML";
  const open = [];
  let first = null;
  let at = 0;
  for (const m of body.matchAll(
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g,
  )) {
    const between = body.slice(at, m.index);
    if (between.includes("<")) return `a broken tag after "${body.slice(Math.max(0, at - 30), at)}"`;
    if (/&(?!(?:#\d+|#x[\da-f]+|amp|lt|gt|quot|apos);)/i.test(between)) return `a bare "&" near "${between.trim().slice(0, 40)}"`;
    at = m.index + m[0].length;
    const [, closing, name, , alone] = m;
    if (!name) continue;
    if (first && !open.length) return `more after </${first}>`;
    first ??= name;
    if (closing) {
      const was = open.pop();
      if (was !== name) return `</${name}> closes <${was ?? "nothing"}>`;
    } else if (!alone) open.push(name);
  }
  if (body.slice(at).trim()) return "it ends in the middle";
  if (open.length) return `<${open.at(-1)}> is never closed`;
  return first === root ? null : `it starts with <${first}>, not <${root}>`;
}

const tag = (xml, name) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? plain(m[1]).trim() : null;
};
/** "12.50 CAD" in cents, or null. */
const feedCents = (text) => {
  const m = /^(\d+(?:\.\d{1,2})?) CAD$/.exec(text ?? "");
  return m ? Math.round(Number(m[1]) * 100) : null;
};
/** The path of an address in the sitemap or the feed (a local build writes the live site's addresses). */
const pathOf = (address) => {
  const { pathname, search } = new URL(address);
  return pathname + search;
};

/** The Product in a page's structured data, or null. */
function productData(html) {
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const data = JSON.parse(json);
      if (data["@type"] === "Product") return data;
    } catch {
      // reported by the caller as no product data
    }
  }
  return null;
}

/** What robots.txt tells every crawler ("User-agent: *"): the paths it is asked to leave. */
export function disallowed(robots) {
  const paths = [];
  let forAll = false;
  let naming = false;
  for (const line of robots.split(/\r?\n/)) {
    const m = /^\s*([\w-]+)\s*:\s*([^#]*)/.exec(line);
    if (!m) continue;
    const [name, value] = [m[1].toLowerCase(), m[2].trim()];
    if (name === "user-agent") {
      forAll = (naming && forAll) || value === "*";
      naming = true;
    } else {
      naming = false;
      if (name === "disallow" && forAll && value) paths.push(value);
    }
  }
  return paths;
}

/** Reads from the site: each address once per try, at most AT_ONCE at a time. */
function reader(base, timeoutMs) {
  const known = new Map();
  const waiting = [];
  let running = 0;
  const turn = async (job) => {
    if (running >= AT_ONCE) await new Promise((go) => waiting.push(go));
    else running++;
    try {
      return await job();
    } finally {
      // the place goes straight to the next in line, so a newcomer never makes it one too many
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
  const ask = (address, method) =>
    turn(async () => {
      try {
        const answer = await fetch(address, { method, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
        const text = method === "HEAD" ? "" : await answer.text();
        return { status: answer.status, headers: answer.headers, text };
      } catch (error) {
        throw new Wrong(
          error?.name === "TimeoutError"
            ? `${address} did not answer within ${timeoutMs / 1000} seconds`
            : `${address} could not be read (${error?.cause?.code ?? error?.message})`,
        );
      }
    });
  const read = (path, method = "GET") => {
    const address = new URL(path, base).href;
    const key = `${method} ${address}`;
    if (!known.has(key)) known.set(key, ask(address, method));
    return known.get(key);
  };
  return { get: (path) => read(path), head: (path) => read(path, "HEAD"), forget: () => known.clear() };
}

async function ok(answer, path) {
  const a = await answer;
  const to = a.headers.get("location");
  must(a.status === 200, `${path} answered ${a.status}${to ? ` (to ${to})` : ""}, not 200`);
  return a;
}
const isPage = (a) => /text\/html/i.test(a.headers.get("content-type") ?? "") || /^\s*<!doctype html/i.test(a.text);

/** A page with a title; `written`: one the build wrote for this address (it names the address as its own), not the plain app. */
async function page(site, path, written) {
  const a = await ok(site.get(path), path);
  must(isPage(a), `${path} is not a page (${a.headers.get("content-type")})`);
  must(/<title>\s*[^<\s]/.test(a.text), `${path} has no title`);
  must(!written || /<link rel="canonical"/.test(a.text), `${path} is the plain app: the build wrote no page for it`);
}

async function sitemap(site) {
  const a = await ok(site.get("/sitemap.xml"), "/sitemap.xml");
  const problem = xmlProblem(a.text, "urlset");
  must(!problem, `sitemap.xml cannot be read: ${problem}`);
  const addresses = [...a.text.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => plain(m[1]).trim());
  must(addresses.length > 0, "sitemap.xml lists no pages");
  return addresses;
}
const inSitemap = async (site, start) => (await sitemap(site)).map(pathOf).filter((p) => p.startsWith(start));

/** Every product of the Google Shopping feed: { id, path, cents (what the shopper pays), and the fields Google needs }. */
async function feed(site) {
  const a = await ok(site.get("/google-shopping.xml"), "/google-shopping.xml");
  const problem = xmlProblem(a.text, "rss");
  must(!problem, `google-shopping.xml cannot be read: ${problem}`);
  return [...a.text.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => ({
    id: tag(item, "g:id") ?? "an item without an id",
    link: tag(item, "g:link"),
    photo: tag(item, "g:image_link"),
    availability: tag(item, "g:availability"),
    condition: tag(item, "g:condition"),
    prices: [tag(item, "g:price"), tag(item, "g:sale_price")].filter((p) => p !== null).map(feedCents),
  }));
}

function yearLong(a, path) {
  const cache = a.headers.get("cache-control") ?? "";
  must(/max-age=31536000\b/.test(cache) && /immutable/.test(cache), `${path} is not kept for a year (Cache-Control: ${cache || "none"})`);
}

/** `count` of the list, spread evenly over it. */
const spread = (list, count) =>
  list.length <= count ? list : Array.from({ length: count }, (_, i) => list[Math.floor((i * list.length) / count)]);

/** The checks, in the order they are printed. Each returns a note for its line (or nothing), or throws Wrong or Skipped. */
function checksFor({ base, live, closed, otherAddresses }) {
  const host = new URL(base).host;
  return [
    ...WRITTEN_PAGES.map((path) => [`page ${path}`, (site) => page(site, path, true)]),
    ...APP_PAGES.map((path) => [`page ${path}`, (site) => page(site, path, false)]),
    ["section pages", async (site) => (await Promise.all(SECTIONS.map((path) => page(site, path, true))), SECTIONS.join(" "))],
    ...[
      ["a category page", "/category/"],
      ["a product page", "/product/"],
    ].map(([name, start]) => [
      name,
      async (site) => {
        const [path] = await inSitemap(site, start);
        if (!path) {
          must(!live, `the sitemap lists no ${start} address`);
          throw new Skipped("the sitemap lists none");
        }
        await page(site, path, true);
        return path;
      },
    ]),
    [
      "built script is kept for a year",
      async (site) => {
        const home = await ok(site.get("/"), "/");
        const path = /<script[^>]*\ssrc="(\/assets\/build\/[^"]+\.js)"/.exec(home.text)?.[1];
        must(path, "the home page names no script under /assets/build/");
        const script = await ok(site.get(path), path);
        must(!isPage(script), `${path} is a page, not a script`);
        yearLong(script, path);
        return path;
      },
    ],
    [
      "missing built file is a 404",
      async (site) => {
        const path = `/assets/build/no-such-file-${Date.now().toString(36)}.js`;
        const { status } = await site.get(path);
        must(status === 404, `${path} answered ${status}, not 404`);
      },
    ],
    ...["/", "/app.html", MASCOT].map((path) => [
      `${path} is checked for a newer copy every time`,
      async (site) => {
        const cache = (await ok(site.head(path), path)).headers.get("cache-control") ?? "";
        must(/\bno-cache\b|\bno-store\b|\bmax-age=0\b/.test(cache), `browsers may keep it (Cache-Control: ${cache || "none"})`);
      },
    ]),
    [
      "security headers",
      async (site) => {
        const { headers } = await ok(site.get("/"), "/");
        const tidy = (v) => v.replace(/\s+/g, " ").trim().toLowerCase();
        const expected = Object.entries(siteHeaders());
        const bad = expected.filter(([name, value]) => !tidy(headers.get(name) ?? "").includes(tidy(value)));
        must(!bad.length, some(bad.map(([name]) => `${name} is ${headers.get(name) ?? "missing"}`)));
        return `${expected.length} headers`;
      },
    ],
    [
      "Apple Pay's domain file",
      async (site) => {
        const a = await ok(site.get(APPLE_PAY), APPLE_PAY);
        must(a.text.trim() && !isPage(a), "the app's page is served instead of the file");
      },
    ],
    [
      closed ? "closed to search engines" : "open to search engines",
      async (site) => {
        const robots = await ok(site.get("/robots.txt"), "/robots.txt");
        must(!isPage(robots) && /^\s*user-agent\s*:/im.test(robots.text), "robots.txt is not a robots file");
        const shut = disallowed(robots.text).includes("/");
        const home = await ok(site.get("/"), "/");
        const unlisted = /noindex/i.test(home.headers.get("x-robots-tag") ?? "");
        if (closed) {
          must(shut, 'robots.txt does not say "Disallow: /"');
          must(unlisted, "the X-Robots-Tag: noindex header is missing");
          return;
        }
        must(!shut, 'robots.txt says "Disallow: /": search engines are asked to leave');
        must(!unlisted, "the X-Robots-Tag header says noindex");
        must(!/<meta[^>]+name="robots"[^>]+noindex/i.test(home.text), "the home page says noindex");
        must(/^\s*sitemap\s*:\s*\S+/im.test(robots.text), "robots.txt does not name the sitemap");
      },
    ],
    [
      "sitemap.xml",
      async (site) => {
        const addresses = await sitemap(site);
        // a local build writes the live site's addresses
        const elsewhere = live ? addresses.filter((a) => new URL(a).host !== host) : [];
        must(!elsewhere.length, `it lists pages of another site: ${some(elsewhere)}`);
        return `${addresses.length} pages`;
      },
    ],
    [
      "google-shopping.xml",
      async (site) => {
        const items = await feed(site);
        if (!items.length) {
          must(!live, "it lists no products");
          throw new Skipped("it lists no products");
        }
        const bad = items.flatMap((i) => {
          const wrong = [
            (!i.prices.length || i.prices.some((c) => !c)) && "no price above 0",
            !/^https?:\/\/\S+$/.test(i.photo ?? "") && "no photo",
            !["in_stock", "out_of_stock", "preorder", "backorder"].includes(i.availability) && "no availability",
            !["new", "refurbished", "used"].includes(i.condition) && "no condition",
            !/^https?:\/\/\S+$/.test(i.link ?? "") && "no link",
          ].filter(Boolean);
          return wrong.length ? [`${i.id}: ${wrong.join(", ")}`] : [];
        });
        must(!bad.length, some(bad));
        return `${items.length} products`;
      },
    ],
    [
      "product pages agree with the feed",
      async (site) => {
        const paths = await inSitemap(site, "/product/");
        if (!paths.length) {
          must(!live, "the sitemap lists no products");
          throw new Skipped("the sitemap lists no products");
        }
        const cents = new Map((await feed(site)).filter((i) => i.link).map((i) => [pathOf(i.link), i.prices.at(-1)]));
        const sample = spread(paths, SAMPLE);
        let compared = 0;
        const bad = await Promise.all(
          sample.map(async (path) => {
            try {
              const a = await ok(site.get(path), path);
              const price = Number(productData(a.text)?.offers?.price ?? NaN);
              must(Number.isFinite(price), `${path} has no product data with a price`);
              if (!cents.has(path)) return null; // no photo or no price: left out of the feed on purpose
              compared++;
              must(Math.round(price * 100) === cents.get(path), `${path} says $${price}, the feed $${cents.get(path) / 100}`);
              return null;
            } catch (error) {
              if (error instanceof Wrong) return error.message;
              throw error;
            }
          }),
        );
        must(!bad.some(Boolean), some(bad.filter(Boolean)));
        must(compared > 0 || !cents.size, "none of the sampled products is in the feed");
        return `${sample.length} of ${paths.length} read, ${compared} compared`;
      },
    ],
    ...otherAddresses.map((address) => [
      `${address} leads here`,
      async (site) => {
        const path = "/events";
        const a = await site.get(`${address}${path}`);
        must(a.status === 301, `it answered ${a.status}, not 301`);
        // an http address may first be sent to its own https one
        let to = new URL(a.headers.get("location") ?? "", address).href;
        const secure = address.replace(/^http:/, "https:");
        if (secure !== address && to === `${secure}${path}`) {
          const next = await site.get(to);
          must(next.status === 301, `${to} answered ${next.status}, not 301`);
          to = new URL(next.headers.get("location") ?? "", to).href;
        }
        must(to === `${base}${path}`, `it leads to ${to}, not ${base}${path}`);
      },
    ]),
  ];
}

/** The commit the site was built from (VITE_RELEASE, sent with browser error reports), or null when the build does not say. */
async function releaseOf(site) {
  const home = await site.get("/");
  const path = /<script[^>]*\ssrc="(\/assets\/build\/[^"]+\.js)"/.exec(home.text)?.[1];
  return path ? (/\brelease:["'`]([0-9a-f]{7,40})["'`]/.exec((await site.get(path)).text)?.[1] ?? null) : null;
}

/**
 * Runs every check against the address and returns { results: [{ name, state: "pass" | "fail" | "skip", note }], release }.
 * `closed`: the site should turn search engines away (by default, every public address but the live one).
 */
export async function checkRelease(
  address,
  { live, closed, otherAddresses, timeoutMs = TIMEOUT_MS, retryAfterMs = 15_000, onRetry = () => {} } = {},
) {
  const { origin, hostname } = new URL(address);
  const local = ["localhost", "127.0.0.1"].includes(hostname);
  live ??= origin === LIVE;
  closed ??= !live && !local;
  otherAddresses ??= live ? OTHER_ADDRESSES : [];
  const site = reader(origin, timeoutMs);
  const run = async ([name, check]) => {
    try {
      return { name, state: "pass", note: (await check(site)) ?? "" };
    } catch (error) {
      if (error instanceof Skipped) return { name, state: "skip", note: error.message };
      // anything else (an address that is none, data of another shape) is the site's answer not being what it should be
      return { name, state: "fail", note: error instanceof Error ? error.message : String(error) };
    }
  };
  const checks = checksFor({ base: origin, live, closed, otherAddresses });
  let results = await Promise.all(checks.map(run));
  const failed = results.filter((r) => r.state === "fail").length;
  if (failed) {
    onRetry(failed);
    await new Promise((done) => setTimeout(done, retryAfterMs));
    site.forget();
    results = await Promise.all(results.map((r, i) => (r.state === "fail" ? run(checks[i]) : r)));
  }
  return { results, release: await releaseOf(site).catch(() => null) };
}

async function main(args) {
  const options = { ...(args.includes("--closed") && { closed: true }), ...(args.includes("--open") && { closed: false }) };
  const [given] = args.filter((a) => !a.startsWith("--"));
  let address;
  try {
    address = new URL(given);
    if (!/^https?:$/.test(address.protocol)) throw new Error();
  } catch {
    console.error(
      "Usage: npm run check:release -- https://spinhobby.com\n" +
        "  --closed or --open: whether search engines should be turned away (worked out from the address otherwise; a local copy: open)",
    );
    return 2;
  }
  console.log(`Checking ${address.origin} (reading only)\n`);
  const { results, release } = await checkRelease(address.origin, {
    ...options,
    onRetry: (n) => console.log(`${n} failed at first: asking once more in 15 seconds, in case a release was going out.\n`),
  });
  for (const { name, state, note } of results) console.log(`${state.toUpperCase()}  ${name}${note ? `: ${note}` : ""}`);
  const count = (state) => results.filter((r) => r.state === state).length;
  if (release) console.log(`\nRelease: ${release} (compare with the commit you released)`);
  console.log(`\n${count("pass")} passed, ${count("fail")} failed, ${count("skip")} skipped`);
  return count("fail") ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
