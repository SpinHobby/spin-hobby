// Tests for scripts/font-loading.mjs (flag "fontLoading": the fonts from the shop's own copies). Run with `npm run test:csp`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { buildPolicy, inlineHashes } from "./csp.mjs";
import {
  FALLBACK,
  faces,
  FIRST_SCREEN,
  fontHead,
  fontLoading,
  FONTS_CSS,
  GOOGLE_BLOCK,
  japaneseCss,
  split,
  titleFonts,
} from "./font-loading.mjs";
import { afterFirstPaint, FONT_RULES, OWN_WORDS, startFonts, turnOnFonts } from "../src/fontLoading.js";
import vm from "node:vm";

const PUBLIC = join(import.meta.dirname, "..", "public");
const css = readFileSync(FONTS_CSS, "utf8");
const google = faces(css);
const indexHtml = readFileSync(join(import.meta.dirname, "..", "index.html"), "utf8");
const FAMILY = "M PLUS Rounded 1c";

/** The file a character is drawn from: the last rule that lists it, as browsers match @font-face rules. */
function fileFor(rules, family, weight, ch) {
  const cp = ch.codePointAt(0);
  for (let i = rules.length - 1; i >= 0; i--) {
    const f = rules[i];
    if (f.family === family && f.weight === weight && f.ranges.some(([a, z]) => cp >= a && cp <= z)) return f.url;
  }
  return null;
}

/** The rules in the order the page has them with the flag on: japanese.css's <link> first, then the page's own <style>. */
const flagOnOrder = () => [...faces(japaneseCss(css)), ...split(css).inPage];

// Characters that show in the display face: the shop's own words, the sample shop's titles, the live catalogue's Japanese titles
// (read 2026-12-19), and kana, kanji and full-width punctuation such titles use.
const SAMPLES = [
  OWN_WORDS.text,
  "Pokémon TCG (Japanese): Terastal Festival Booster Box",
  "Luffy 完全タイ",
  "[Tapestry]緋色雪 mediation",
  "フリーレン洋服",
  "フリーレン洋服「緋色雪」完全タイ！",
  "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞゃゅょっー",
  "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンガギグゲゴヴャュョッー",
  "初音ミク鬼滅の刃呪術廻戦僕のヒーローアカデミア進撃の巨人葬送のフリーレン推しの子東方一番くじ限定予約特典",
  "「」『』【】、。・！？（）～：＃＆＋－＝￥０１２３４５６７８９ＡＢＣａｂｃ　",
  "× ’ é — – · → ★ ♥ ©",
];

test("fonts.css names only files that are here, woff2 each, and both licences sit beside them", () => {
  const all = faces(css);
  assert.ok(all.length > 250, `${all.length} rules`);
  for (const f of all) {
    assert.match(f.url, /^\/assets\/fonts\/[a-z0-9]+\/v\d+\/[\w.-]+\.woff2$/);
    const file = join(PUBLIC, f.url);
    assert.ok(existsSync(file), f.url);
  }
  for (const url of new Set(all.map((f) => f.url))) assert.equal(readFileSync(join(PUBLIC, url)).toString("latin1", 0, 4), "wOF2", url);
  for (const name of ["OFL-M-PLUS-Rounded-1c.txt", "OFL-Plus-Jakarta-Sans.txt"])
    assert.match(readFileSync(join(PUBLIC, "assets", "fonts", name), "utf8"), /SIL OPEN FONT LICENSE Version 1\.1/);
});

test("with the flag on, every character of every range is drawn from the same file as with Google's stylesheet", () => {
  const on = flagOnOrder();
  assert.equal(on.length, google.length);
  // the order matters: with japanese.css after the page's rules, some Latin characters would come from Japanese files
  const { inPage } = split(css);
  assert.notEqual(fileFor([...inPage, ...faces(japaneseCss(css))], FAMILY, "700", "é"), fileFor(google, FAMILY, "700", "é"));
  let checked = 0;
  for (const family of new Set(google.map((f) => f.family)))
    for (const weight of new Set(google.filter((f) => f.family === family).map((f) => f.weight)))
      for (const f of google.filter((g) => g.family === family && g.weight === weight))
        for (const [a, z] of f.ranges)
          for (let cp = a; cp <= z; cp++) {
            const ch = String.fromCodePoint(cp);
            assert.equal(fileFor(on, family, weight, ch), fileFor(google, family, weight, ch), `${family} ${weight} U+${cp.toString(16)}`);
            checked++;
          }
  assert.ok(checked > 30000, `${checked} characters`);
});

test("the titles' kana, kanji and full-width punctuation still have a file in the display face, at both weights", () => {
  const on = flagOnOrder();
  for (const weight of ["700", "800"])
    for (const s of SAMPLES)
      for (const ch of s.replace(/\s/g, "")) {
        const url = fileFor(on, FAMILY, weight, ch);
        assert.ok(url && existsSync(join(PUBLIC, url)), `${weight} ${ch} U+${ch.codePointAt(0).toString(16)}`);
        assert.equal(url, fileFor(google, FAMILY, weight, ch));
      }
});

test("the page carries the rules for all but Japanese, and for the shop's own Japanese words; japanese.css has the rest", () => {
  const { inPage, later } = split(css);
  assert.ok(inPage.every((f) => f.subset !== "" || f.weight === OWN_WORDS.weight));
  assert.ok(later.length > 200 && later.every((f) => f.subset === "" && f.family === FAMILY));
  for (const ch of OWN_WORDS.text)
    assert.ok(
      inPage.some((f) => f.url === fileFor(google, FAMILY, "700", ch)),
      ch,
    );
  const html = fontHead(indexHtml, true, css);
  assert.ok(Buffer.byteLength(html.match(/<style\b[\s\S]*?<\/style>/)[0]) < 20000, "the page's own font rules stay small");
});

test("flag off: the page's head is index.html's Google Fonts block as written, only the marks taken out", () => {
  const off = fontHead(indexHtml, false, css);
  assert.equal(
    off,
    indexHtml.replace(GOOGLE_BLOCK, (_, block) => block),
  );
  assert.doesNotMatch(off, /fontLoading: Google Fonts|\/fontLoading -->|\/assets\/fonts\//);
  assert.match(off, /fonts\.googleapis\.com\/css2\?family=M\+PLUS\+Rounded\+1c/);
  assert.throws(() => fontHead("<head></head>", true, css), /lost its "fontLoading" marks/);
});

test("flag on: nothing from Google, no font rule for the first paint, japanese.css before the page's own rules", () => {
  const on = fontHead(indexHtml, true, css);
  const head = on.slice(0, on.indexOf("</head>"));
  assert.doesNotMatch(head, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.doesNotMatch(head, /as="font"/);
  const link = head.indexOf('href="/assets/fonts/japanese.css?v=');
  assert.ok(link > 0 && link < head.indexOf("<style"), "japanese.css's rules come before the page's own, as in Google's order");
  // both wait for the app (src/fontLoading.js), which turns on exactly these
  const waiting = [...head.matchAll(/<(?:link|style)\b[^>]*\bid="([^"]+)"[^>]*\bmedia="print"/g)].map((m) => m[1]);
  assert.deepEqual(waiting, FONT_RULES);
  // without JavaScript, the whole of fonts.css
  assert.match(head, /<noscript>\s*<link rel="stylesheet" href="\/assets\/fonts\/fonts\.css\?v=\w+" \/>\s*<\/noscript>/);
});

/** A small site in a temporary folder: one script, and a public folder with a font file and another picture. */
function smallSite(t) {
  const root = mkdtempSync(join(tmpdir(), "font-loading-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "public", "assets", "fonts", "family"), { recursive: true });
  writeFileSync(join(root, "public", "assets", "fonts", "family", "a.woff2"), "wOF2");
  writeFileSync(join(root, "public", "assets", "mascot.png"), "png");
  writeFileSync(join(root, "main.js"), "console.log(1);\n");
  return root;
}

test("a build with the flag off leaves the shop's own font files out; the next one with the flag on has them", async (t) => {
  const root = smallSite(t);
  const font = join("assets", "fonts", "family", "a.woff2");
  for (const on of [true, false, true]) {
    await build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [fontLoading(() => on)],
      build: { outDir: "out", rollupOptions: { input: join(root, "main.js") } },
    });
    assert.equal(existsSync(join(root, "out", font)), on, `flag ${on ? "on" : "off"}: the font file`);
    assert.equal(existsSync(join(root, "out", "assets", "fonts")), on, `flag ${on ? "on" : "off"}: the folder`);
    assert.equal(existsSync(join(root, "out", "assets", "fonts", "japanese.css")), on, `flag ${on ? "on" : "off"}: japanese.css`);
    assert.ok(existsSync(join(root, "out", "assets", "mascot.png")), "the rest of public/assets is still published");
    assert.ok(existsSync(join(root, "public", font)), "public/ itself is not touched");
  }
});

test("the dev server removes nothing, flag on or off", async (t) => {
  const root = smallSite(t);
  for (const on of [true, false]) {
    const plugin = fontLoading(() => on);
    await plugin.configResolved({ command: "serve", root, build: { outDir: "public" } });
    plugin.writeBundle();
    assert.ok(existsSync(join(root, "public", "assets", "fonts", "family", "a.woff2")));
  }
});

test("the security policy allows the fonts from wherever the head loads them, flag on and off", () => {
  const policy = buildPolicy({ api: "https://api.spinhobby.com", hashes: { scripts: new Set(), handlers: new Set() } });
  const directive = (name) =>
    policy
      .split("; ")
      .find((d) => d.startsWith(`${name} `))
      .split(" ");
  const allows = (name, url) => {
    const list = directive(name);
    return url.startsWith("/") ? list.includes("'self'") : list.includes(new URL(url).origin);
  };
  for (const on of [false, true]) {
    const head = fontHead(indexHtml, on, css).split("</head>")[0];
    const hrefs = [...head.matchAll(/<link\b(?![^>]*preconnect)[^>]*?\bhref="([^"]+)"/g)].map((m) => m[1]).filter((h) => /fonts/.test(h));
    assert.ok(hrefs.length >= 2);
    for (const href of hrefs) assert.ok(allows(href.includes(".woff2") ? "font-src" : "style-src", href), `${on ? "on" : "off"}: ${href}`);
    // the files Google's stylesheet names, and the shop's own copies
    assert.ok(allows("font-src", on ? "/assets/fonts/x.woff2" : "https://fonts.gstatic.com/s/x.woff2"));
    if (on) assert.ok(directive("style-src").includes("'unsafe-inline'"), "the page's own <style> of font rules");
  }
});

test("the first screen's fonts are asked for after the first paint, or at once where the browser cannot say", () => {
  let ran = 0;
  afterFirstPaint(() => ran++, undefined);
  assert.equal(ran, 1);
  let callback;
  class Observer {
    static supportedEntryTypes = ["paint"];
    constructor(cb) {
      callback = cb;
    }
    observe() {}
    disconnect() {}
  }
  afterFirstPaint(() => ran++, Observer);
  callback({ getEntriesByName: () => [] });
  assert.equal(ran, 1, "first-paint (no content yet) is not enough");
  callback({ getEntriesByName: () => [{}] });
  assert.equal(ran, 2);
});

test("the page lists the first screen's Latin files and the home page's own words' files for the app to ask for", () => {
  const head = fontHead(indexHtml, true, css);
  const style = head.match(/<style id="font-rules" media="print" data-first-screen="([^"]+)" data-home="([^"]+)">/);
  const [firstScreen, home] = [style[1].split(" "), style[2].split(" ")];
  const named = (url) => google.filter((f) => f.url === url).map((f) => `${f.family} ${f.weight} ${f.subset || "Japanese"}`);
  assert.deepEqual(firstScreen.map(named), [
    [
      "Plus Jakarta Sans 400 latin",
      "Plus Jakarta Sans 500 latin",
      "Plus Jakarta Sans 600 latin",
      "Plus Jakarta Sans 700 latin",
      "Plus Jakarta Sans 800 latin",
    ],
    ["M PLUS Rounded 1c 700 latin"],
  ]);
  assert.equal(FIRST_SCREEN.length, 2);
  // the home page's own words: exactly the files their characters are drawn from
  const own = new Set([...OWN_WORDS.text].map((ch) => fileFor(google, FAMILY, OWN_WORDS.weight, ch)));
  assert.deepEqual(new Set(home), own);
  for (const url of [...firstScreen, ...home]) assert.ok(existsSync(join(PUBLIC, url)), url);
});

test("the app asks for those files first, then turns the font rules on; a page without them is fine", () => {
  const made = [];
  const els = {
    "font-rules-japanese": { media: "print" },
    "font-rules": { media: "print", dataset: { firstScreen: "/a.woff2 /b.woff2", home: "/c.woff2" } },
  };
  const doc = {
    getElementById: (id) => els[id] ?? null,
    createElement: () => ({}),
    head: { appendChild: (link) => made.push({ ...link, mediaThen: els["font-rules"].media }) },
  };
  turnOnFonts(false, doc);
  assert.deepEqual(
    made.map((l) => l.href),
    ["/a.woff2", "/b.woff2"],
  );
  assert.ok(made.every((l) => l.rel === "preload" && l.as === "font" && l.crossOrigin === "anonymous" && l.mediaThen === "print"));
  assert.deepEqual(
    FONT_RULES.map((id) => els[id].media),
    ["all", "all"],
  );
  made.length = 0;
  for (const id of FONT_RULES) els[id].media = "print";
  turnOnFonts(true, doc);
  assert.deepEqual(
    made.map((l) => l.href),
    ["/a.woff2", "/b.woff2", "/c.woff2"],
  );
  // rules already on (a product page with a Japanese title): nothing asked for twice
  made.length = 0;
  turnOnFonts(true, doc);
  assert.deepEqual(made, []);
  turnOnFonts(true, { getElementById: () => null });
  turnOnFonts(true, undefined);
});

test("waiting for the files, the rules go on once the last has arrived or failed, and at once when there is none", () => {
  const page = (dataset) => {
    const els = { "font-rules-japanese": { media: "print" }, "font-rules": { media: "print", dataset } };
    const links = [];
    const doc = { getElementById: (id) => els[id] ?? null, createElement: () => ({}), head: { appendChild: (l) => links.push(l) } };
    return { els, links, doc, on: () => FONT_RULES.every((id) => els[id].media === "all") };
  };
  const p = page({ firstScreen: "/a.woff2 /b.woff2", home: "/c.woff2" });
  turnOnFonts(true, p.doc, true);
  assert.equal(p.links.length, 3);
  p.links[0].onload();
  p.links[1].onerror();
  assert.equal(p.on(), false, "one file still on its way");
  p.links[2].onload();
  assert.equal(p.on(), true, "a failed file does not keep the rules off");
  const empty = page({ firstScreen: "", home: "" });
  turnOnFonts(true, empty.doc, true);
  assert.deepEqual(empty.links, []);
  assert.equal(empty.on(), true);
});

test("a product page whose title has Japanese turns its font rules on itself, without holding up the first paint", () => {
  const on = fontHead(indexHtml, true, css);
  const head = (html) => html.split("</head>")[0];
  const jp = titleFonts(on, "フリーレン洋服「緋色雪」完全タイ！ Figure", css);
  assert.notEqual(jp, on);
  // the page's own rules from the start; japanese.css still not render-blocking (media="print"), on once it has arrived
  assert.match(head(jp), /<style id="font-rules" media="all" /);
  assert.match(head(jp), /<link rel="stylesheet" id="font-rules-japanese" href="[^"]+" media="print" onload="this\.media = 'all'" \/>/);
  assert.equal(jp.replace(/ media="all"/, ' media="print"').replace(/ onload="this\.media = 'all'"/, ""), on, "nothing else changes");
  // the security policy allows that handler by its hash
  assert.equal(inlineHashes(head(jp)).handlers.size, 1);
  assert.equal(titleFonts(on, "Pokémon TCG: 151 Ultra-Premium Collection", css), on);
  assert.equal(titleFonts(on, "Luffy 完全タイ", css) === on, false);
  const off = fontHead(indexHtml, false, css);
  assert.equal(titleFonts(off, "フリーレン洋服", css), off, "flag off");
});

test("on a product page the app turns the fonts on at once; elsewhere it waits for the first paint", () => {
  const fakeDoc = () => {
    const els = {
      "font-rules-japanese": { media: "print" },
      "font-rules": { media: "print", dataset: { firstScreen: "/a.woff2", home: "/h.woff2" } },
    };
    const made = [];
    const links = [];
    return {
      els,
      made,
      links,
      getElementById: (id) => els[id] ?? null,
      createElement: () => ({}),
      head: { appendChild: (l) => made.push(l.href) && links.push(l) },
    };
  };
  let callback = null;
  class Observer {
    static supportedEntryTypes = ["paint"];
    constructor(cb) {
      callback = cb;
    }
    observe() {}
    disconnect() {}
  }
  const product = fakeDoc();
  startFonts("/product/sample-x/some-name", product, Observer);
  assert.equal(callback, null, "no waiting");
  assert.deepEqual(product.made, ["/a.woff2"]);
  assert.equal(product.els["font-rules"].media, "all");
  for (const [path, files] of [
    ["/", ["/a.woff2", "/h.woff2"]],
    ["/checkout", ["/a.woff2"]],
  ]) {
    const doc = fakeDoc();
    callback = null;
    startFonts(path, doc, Observer);
    assert.equal(doc.els["font-rules"].media, "print", `${path}: not before the first paint`);
    callback({ getEntriesByName: () => [{}] });
    assert.deepEqual(doc.made, files);
    // the rules wait for every file, so the page swaps to them in one layout
    assert.equal(doc.els["font-rules"].media, "print", `${path}: not before the files have arrived`);
    for (const link of doc.links) link.onload();
    assert.equal(doc.els["font-rules"].media, "all");
  }
});

test("if the app never turns the fonts on, the head's own script does 3 s after the page has loaded, allowed by its hash", () => {
  const head = fontHead(indexHtml, true, css).split("</head>")[0];
  const scripts = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const body = scripts.find((b) => b.includes(FALLBACK));
  assert.ok(body, "the fallback is in the head");
  const els = Object.fromEntries(FONT_RULES.map((id) => [id, { media: "print" }]));
  let onLoad, timer, delay;
  vm.runInNewContext(body, {
    addEventListener: (type, fn) => type === "load" && (onLoad = fn),
    setTimeout: (fn, ms) => ((timer = fn), (delay = ms)),
    document: { getElementById: (id) => els[id] ?? null },
  });
  assert.equal(timer, undefined, "nothing before the page has loaded");
  onLoad();
  assert.equal(delay, 3000);
  assert.ok(FONT_RULES.every((id) => els[id].media === "print"));
  timer();
  assert.ok(FONT_RULES.every((id) => els[id].media === "all"));
  // scripts/csp.mjs allows each inline script of the built pages by its exact hash
  assert.equal(inlineHashes(head).scripts.size, scripts.length);
});
