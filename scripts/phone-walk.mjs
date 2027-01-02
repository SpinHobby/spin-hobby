/* global document, window, getComputedStyle, innerHeight, scrollY, scrollBy, scrollTo, requestAnimationFrame, cancelAnimationFrame */
// The phone walk: opens the shop's pages at phone widths in a headless browser, measures them (phone-measure.mjs) and prints what breaks:
// sideways overflow, small things to press, low main actions, small or cut text, names cut before the character, bars over each other or
// over the focused field. It reads a local shop only, and never pays. An emulated phone is not a phone: try a real one before a release.
//
//   1. the API: `npm run dev:local` in spin-hobby-server   2. the website: `npm run dev` (or a build, for production's flags)
//   3. node scripts/phone-walk.mjs --base http://localhost:3000 --api http://localhost:8080
//
//   --browser chromium (an Android phone, 4 times slower processor; the default), webkit (an iPhone) or firefox
//   --widths 320,360,390,430   --only home,product   --shots <folder>   --json <file>   --scroll (long frames too, chromium)
//
// Playwright is not one of the website's packages: have `playwright`, `@playwright/test` or `playwright-core` here, or name a folder that has it
// in PLAYWRIGHT_FROM. Without Playwright's own browsers the computer's Chrome and Firefox are used. Exit code 1 when anything is found.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { coveredFocus, measure } from "./phone-measure.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const base = option("base", "http://localhost:3000").replace(/\/$/, "");
const api = option("api", "http://localhost:8080").replace(/\/$/, "");
const browserName = option("browser", "chromium");
const widths = option("widths", "320,360,390,430").split(",").map(Number);
const only = option("only", "")?.split(",").filter(Boolean);
const shots = option("shots", "");
for (const url of [base, api])
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error(`${url}: the phone walk is for a local shop only`);

async function playwright() {
  const from = createRequire(process.env.PLAYWRIGHT_FROM ? join(resolve(process.env.PLAYWRIGHT_FROM), "x.js") : import.meta.url);
  for (const name of ["playwright", "@playwright/test", "playwright-core"]) {
    try {
      return from(name);
    } catch {
      /* the next one */
    }
  }
  throw new Error("Playwright is not installed here: see the top of scripts/phone-walk.mjs");
}
async function launch(type) {
  const own = { chromium: "chrome", firefox: "moz-firefox" }[browserName];
  return type.launch().catch((error) => {
    if (own) return type.launch({ channel: own });
    throw error;
  });
}

// ---- the sample shop's pages
const read = async (path, init) => {
  const r = await fetch(`${api}${path}`, init);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
const listed = (await read("/products?limit=100&sort=featured")).items;
const one = async (status) => (await read(`/products?limit=24&status=${status}`)).items.find((p) => p.priceCents > 0);
const [inStock, preorder, sold] = await Promise.all(["in", "pre", "out"].map(one));
const characters = listed.filter((p) => p.character).map((p) => [p.name, p.character]);
// a sample customer of `npm run dev:local` (spin-hobby-server scripts/dev-local.mjs); it exists in a local shop only
const signIn = { email: "hana@spinhobby.test", password: "spinhobby" };
const post = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const session = await read("/auth/login", post(signIn));

const addToCart = async (page) => {
  await page.locator(".sf-pp__buyrow .sf-pp__cta").click();
  await page.locator(".sf-pp__added, .sh-toast").first().waitFor();
};
const PAGES = {
  home: { path: "/" },
  category: { path: "/figures" },
  search: { path: "/?q=miku" },
  product: { path: `/product/${inStock.id}` },
  preorder: { path: `/product/${preorder.id}` },
  sold: { path: `/product/${sold.id}` },
  cart: {
    path: `/product/${inStock.id}`,
    still: true,
    async before(page) {
      await addToCart(page);
      await page.locator(".sf-cart-btn").click();
      await page.locator(".sh-drawer .sf-cart-line").first().waitFor();
    },
  },
  checkout: {
    path: `/product/${inStock.id}`,
    async before(page) {
      await addToCart(page);
      await page.goto(`${base}/checkout`);
      await page.locator("input").first().waitFor();
    },
  },
  orderStatus: { path: "/order-status" },
  ...Object.fromEntries(
    ["Orders", "Wishlist", "Addresses", "Profile"].map((tab) => [
      `account${tab}`,
      {
        path: "/account",
        signedIn: true,
        async before(page) {
          // on a phone the tabs are behind the menu button; production has no account page yet (flag "account")
          const menu = page.getByRole("button", { name: "Open menu" });
          if (
            !(await menu.waitFor({ timeout: 8000 }).then(
              () => true,
              () => false,
            ))
          )
            return false;
          await menu.click();
          await page.locator(".ui-side.is-open").getByRole("button", { name: tab }).click();
        },
      },
    ]),
  ),
  soldPage: { path: "/sold" },
  events: { path: "/events" },
};

// Found, looked at and left as they are: each is a design choice of the shop's owner. Listed at the end of a run, and never a failure.
const ACCEPTED = [
  ["cut-text", /sf-card__series|sold-series/, "a long series name on a card ends in … on one line"],
  ["cut-text", /sf-card__status/, "a pre-order card's line (release, then order by) ends in … on one line"],
  ["cut-text", /sf-sold__name/, "names under Recently sold are one line"],
  ["cut-text", /^b "/, "the phone buy bar's product name is one line"],
  ["cut-text", /sf-utility__ship/, "the strip above the header is one line on a 320 px phone"],
];
const accepted = new Map();
const MAIN = ".sf-pp__cta, .sf-pp__now, .sf-pp__sticky button, .sf-cart-foot__cta, .sf-pp__checkout, .ck-pay, .sf-filter-btn, .sf-cart-btn";
const settle = async (page) => {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(async () => {
    await document.fonts.ready;
    // the STAGING label (src/StagingBadge.tsx) is no part of the shop; hidden, not removed, as React still owns it
    const label = document.querySelector('button[title="Click to shrink"]');
    if (label) label.style.display = "none";
  });
  // the "server is slow" banner (src/ServerStatus.tsx) belongs to a busy computer, not to the page
  await page.waitForFunction(() => !/shop server|Taking longer than usual|Reconnecting to the shop/.test(document.body.innerText), null, {
    timeout: 60000,
  });
  await page.waitForTimeout(700);
};

const profile = (width) => {
  const phone = { viewport: { width, height: Math.round(width * 2.05) }, deviceScaleFactor: 2 };
  if (browserName === "firefox") return phone; // Firefox has no phone mode: a narrow window
  const agent =
    browserName === "webkit"
      ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"
      : "Mozilla/5.0 (Linux; Android 14; SM-A155W) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
  return { ...phone, isMobile: true, hasTouch: true, userAgent: agent };
};

const pw = await playwright();
const browser = await launch(pw[browserName]);
const results = [];
if (shots) mkdirSync(shots, { recursive: true });

async function walk(name, width) {
  const { path, before, signedIn, still } = PAGES[name];
  const context = await browser.newContext(profile(width));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => {
    // a browser's note that a size watcher goes on in the next frame: no fault of the page, and nothing a shopper sees
    if (/ResizeObserver loop/.test(e.message)) return;
    errors.push(`${e.name}: ${e.message} ${e.stack ?? ""}`.replace(/\s+/g, " ").slice(0, 400));
  });
  const result = { page: name, width, findings: [], numbers: {} };
  const note = (found, where) => {
    for (const f of found)
      if (!result.findings.some((g) => g.kind === f.kind && g.what === f.what))
        result.findings.push({ ...f, detail: `${f.detail} (${where})` });
  };
  const look = async (where) => {
    const { findings, numbers } = await page.evaluate(measure, { characters, main: MAIN, skip: "iframe" });
    note(findings, where);
    result.numbers = { ...numbers, ...result.numbers };
    if (shots) await page.screenshot({ path: join(shots, `${name}-${width}-${where}.png`) });
  };
  try {
    if (browserName === "chromium") {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }
    if (signedIn) await context.addInitScript((s) => localStorage.setItem("spinhobby-session", JSON.stringify(s)), session);
    await page.goto(`${base}${path}`, { timeout: 60000 });
    await settle(page);
    if ((await before?.(page)) === false) return { ...result, skipped: "not on with these flags" };
    await settle(page);
    await look("top");
    if (!still) {
      // down the page a screen at a time, so late rows are drawn, then the end: nothing there may be under a bar
      if (args.includes("--scroll")) result.numbers.longFrames = await longFrames(page);
      for (let i = 0; i < 40; i++) {
        const more = await page.evaluate(() => {
          scrollBy({ top: innerHeight * 0.8, behavior: "instant" });
          return scrollY + innerHeight < document.documentElement.scrollHeight - 2;
        });
        await page.waitForTimeout(120);
        if (i === 1) await look("middle");
        if (!more || (i > 12 && name !== "home")) break;
      }
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      await page.waitForTimeout(500);
      await look("end");
      note(
        await page.evaluate(() =>
          [...document.querySelectorAll("a[href], button, input")].flatMap((el) => {
            const r = el.getBoundingClientRect();
            if (
              !r.width ||
              r.top < 0 ||
              r.bottom > innerHeight ||
              el.closest("[inert]") ||
              !el.checkVisibility({ visibilityProperty: true })
            )
              return [];
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            let bar = top;
            while (bar && getComputedStyle(bar).position !== "fixed") bar = bar.parentElement;
            if (!bar || bar.contains(el)) return [];
            const words = (e) => (e.getAttribute("aria-label") || e.textContent).trim().slice(0, 40);
            return [{ kind: "covered", what: words(el), detail: `under ${bar.className || bar.tagName}` }];
          }),
        ),
        "end",
      );
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
      await page.waitForTimeout(700); // the header slides back in
    }
    for (let i = 0; i < 45; i++) {
      await page.keyboard.press("Tab");
      let bar = await page.evaluate(coveredFocus);
      // only what stays covered counts: the page may still be scrolling to it, and back at the top the header slides over the strip above it
      for (let wait = 0; bar && wait < 3000; wait += 200) {
        await page.waitForTimeout(200);
        bar = await page.evaluate(coveredFocus);
      }
      if (bar) {
        const what = await page.evaluate(() =>
          (document.activeElement.getAttribute("aria-label") || document.activeElement.textContent).trim().slice(0, 40),
        );
        note([{ kind: "focus-covered", what, detail: `under ${bar}` }], "keyboard");
      }
    }
  } catch (error) {
    result.findings.push({ kind: "walk-failed", what: name, detail: String(error).split("\n")[0] });
  } finally {
    for (const e of errors) result.findings.push({ kind: "page-error", what: name, detail: e });
    await context.close();
  }
  result.findings = result.findings.filter((f) => {
    const choice = ACCEPTED.find(([kind, what]) => kind === f.kind && what.test(f.what))?.[2];
    if (choice) accepted.set(choice, (accepted.get(choice) ?? new Set()).add(`${name} ${width}`));
    return !choice;
  });
  return result;
}

/** Frames over 50 ms while the page is scrolled down and up again by a finger, of all frames. */
async function longFrames(page) {
  await page.evaluate(() => {
    const gaps = (window.__gaps = []);
    let last = performance.now();
    const tick = (now) => {
      gaps.push(now - last);
      last = now;
      window.__raf = requestAnimationFrame(tick);
    };
    window.__raf = requestAnimationFrame(tick);
  });
  const cdp = await page.context().newCDPSession(page);
  const at = { x: 100, y: 400, gestureSourceType: "touch", speed: 1200 };
  await cdp.send("Input.synthesizeScrollGesture", { ...at, yDistance: -3000 });
  await cdp.send("Input.synthesizeScrollGesture", { ...at, yDistance: 3000 });
  return page.evaluate(() => {
    cancelAnimationFrame(window.__raf);
    const gaps = window.__gaps.slice(1);
    return `${gaps.filter((g) => g > 50).length} of ${gaps.length}, longest ${Math.round(Math.max(...gaps))} ms`;
  });
}

let found = 0;
for (const name of Object.keys(PAGES).filter((n) => !only.length || only.includes(n)))
  for (const width of widths) {
    const result = await walk(name, width);
    results.push(result);
    found += result.findings.length;
    console.log(`${name} ${width}${result.skipped ? `: ${result.skipped}` : ""} ${JSON.stringify(result.numbers)}`);
    for (const f of result.findings) console.log(`  ${f.kind}: ${f.what}: ${f.detail}`);
  }
await browser.close();
if (option("json")) writeFileSync(option("json"), JSON.stringify(results, null, 1));
for (const [choice, where] of accepted) console.log(`owner's choice: ${choice} (${[...where].slice(0, 6).join(", ")})`);
console.log(`\n${browserName}: ${found} found on ${results.length} pages`);
process.exit(found ? 1 : 0);
