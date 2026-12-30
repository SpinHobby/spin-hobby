// Feature flag "fontLoading" (src/features.ts): where the site's two typefaces come from. Off: Google Fonts, as before (index.html's
// block between the "fontLoading" marks). On: the shop's own copies in public/assets/fonts (scripts/fetch-fonts.mjs), the same files
// cut into the same character ranges under the same rules, so every character is drawn from the same file as before. What changes is
// when they are fetched, and that the home page swaps from the fallback fonts in one layout instead of one per file; measured on a slow phone, this takes
// away the layout shift Google's late stylesheet caused on the home page and has its fonts in about 1.2 s sooner, and a product
// page's Japanese title gets its files as early or earlier (it does not lower the pages' blocking time):
//  - on every page but a product page, no font file is fetched before the first paint (on a slow phone connection a font file then
//    holds that paint back);
//  - the rules for everything but Japanese (and for the few Japanese characters of the shop's own words drawn in the display face,
//    OWN_WORDS in src/fontLoading.js) are written into the page itself (under 2 KB compressed), the other Japanese ones (product
//    titles...) are in japanese.css; both wait (media="print") until the app turns them on (src/fontLoading.js): just after the first
//    paint, or at once on a product page, which the bare app paints with its title;
//  - at that moment the app also asks for the files every page's first screen draws with (Latin in Plus Jakarta Sans and in M PLUS
//    Rounded 1c 700, and the own words' on the home page) together, instead of the browser finding them one by one, and everywhere
//    but on a product page waits for them all before turning the rules on, so the page is laid out again once for them, not per file;
//  - a built product page whose title has Japanese turns them on itself, without waiting for the app (titleFonts below), so the
//    browser asks for the title's files when it first lays the page out, as with Google's stylesheet;
//  - without JavaScript, <noscript> has the whole of fonts.css; if the app's code fails, a small script in the head turns the rules on
//    3 s after the page has loaded (FALLBACK); a page with no Japanese downloads no Japanese font file.
// Google's order is kept (Japanese rules before the others, which win where both list a character): japanese.css's <link> sits
// before the page's <style>, and the order of the rules, not the order they arrive in, decides.
//
// The flag decides the page's <head>, which is plain HTML, so it is applied when the HTML is built (the Vite plugin below), not in
// the app's code: each build (npm run dev, staging, the live site) gets the head its flag says. scripts/generate-seo.mjs then copies
// that head into every page. A build with the flag off does not publish public/assets/fonts, which no page of it asks for; the files stay
// in the repository, so the first build with the flag on has them again.

import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { loadEnv } from "vite";
import { FONT_RULES, OWN_WORDS } from "../src/fontLoading.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FONTS_CSS = join(ROOT, "public", "assets", "fonts", "fonts.css");
export const JAPANESE_CSS = "/assets/fonts/japanese.css";

/** index.html's Google Fonts block, between these two marks. */
export const GOOGLE_BLOCK = /[ \t]*<!-- fontLoading: Google Fonts -->\r?\n([\s\S]*?)[ \t]*<!-- \/fontLoading -->\r?\n/;

/** The faces every page's first screen draws with, whose files the app asks for just after the first paint (src/fontLoading.js):
 *  Latin in Plus Jakarta Sans (one file has every weight) and in M PLUS Rounded 1c 700. */
export const FIRST_SCREEN = [
  { family: "Plus Jakarta Sans", weight: "400", subset: "latin" },
  { family: "M PLUS Rounded 1c", weight: "700", subset: "latin" },
];

/** The @font-face rules of a Google Fonts stylesheet, in order: the rule's text, family, weight, Google's name for the character
 *  range (none for the numbered Japanese ranges), file and unicode-range. */
export function faces(css) {
  return [...css.matchAll(/(?:\/\* ([^*]+?) \*\/\s*)?(@font-face \{[^}]*\})/g)].map(([, subset, rule]) => {
    const get = (key) => rule.match(new RegExp(`${key}:\\s*([^;]+);`))?.[1].trim() ?? "";
    return {
      rule: rule.replace(/\s*\n\s*/g, ""),
      subset: subset ?? "",
      family: get("font-family").replace(/'/g, ""),
      weight: get("font-weight"),
      url: rule.match(/url\(([^)]+)\)/)?.[1] ?? "",
      ranges: get("unicode-range")
        .split(",")
        .map((r) => r.trim().slice(2).split("-"))
        .map(([a, z]) => [parseInt(a, 16), parseInt(z ?? a, 16)]),
    };
  });
}

export const covers = (face, codePoint) => face.ranges.some(([a, z]) => codePoint >= a && codePoint <= z);

/** fonts.css in two parts, each in fonts.css's order: the rules the page carries itself, and japanese.css. */
export function split(css) {
  const all = faces(css);
  const own = (f) =>
    f.family === OWN_WORDS.family && f.weight === OWN_WORDS.weight && [...OWN_WORDS.text].some((c) => covers(f, c.codePointAt(0)));
  const japanese = (f) => f.subset === "" && !own(f);
  return { inPage: all.filter((f) => !japanese(f)), later: all.filter(japanese) };
}

/** In the head: if the app's code has not turned the font rules on 3 s after the page has loaded (its file failed on a flaky
 *  connection, or it stopped with an error), the page turns them on itself, so it never stays in the fallback fonts for good. The
 *  security policy allows it by its hash (scripts/csp.mjs). */
export const FALLBACK = `addEventListener("load", function () {
        setTimeout(function () {
          ${JSON.stringify(FONT_RULES)}.forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.media = "all";
          });
        }, 3000);
      });`;

/** The head for the shop's own copies (see the top of this file). */
export function selfHostedBlock(css) {
  const { inPage } = split(css);
  // these files may be kept for a year (netlify.toml), so their addresses change with their content
  const version = (text) => createHash("sha256").update(text).digest("hex").slice(0, 10);
  const all = faces(css)
    .map((f) => f.rule)
    .join("\n");
  const firstScreen = FIRST_SCREEN.map((p) => {
    const face = inPage.find((f) => f.family === p.family && f.weight === p.weight && f.subset === p.subset);
    if (!face) throw new Error(`fonts.css has no ${p.family} ${p.weight} ${p.subset}: run node scripts/fetch-fonts.mjs`);
    return face.url;
  });
  const home = inPage.filter((f) => f.subset === "").map((f) => f.url);
  // media="print": not used for the first paint; the app turns them on and asks for these files then (src/fontLoading.js)
  return `    <link rel="stylesheet" id="font-rules-japanese" href="${JAPANESE_CSS}?v=${version(japaneseCss(css))}" media="print" />
    <style id="font-rules" media="print" data-first-screen="${firstScreen.join(" ")}" data-home="${home.join(" ")}">
      ${inPage.map((f) => f.rule).join("\n      ")}
    </style>
    <noscript>
      <link rel="stylesheet" href="/assets/fonts/fonts.css?v=${version(all)}" />
    </noscript>
    <script>
      ${FALLBACK}
    </script>
`;
}

/** japanese.css: the Japanese rules the page does not carry itself. */
export const japaneseCss = (css) =>
  `/* scripts/font-loading.mjs, from fonts.css: the Japanese ranges of M PLUS Rounded 1c. */\n${split(css)
    .later.map((f) => f.rule)
    .join("\n")}\n`;

/** The file a character is drawn from in a face: the last rule that lists it, as browsers match @font-face rules. */
export function fileFor(rules, family, weight, ch) {
  const cp = ch.codePointAt(0);
  for (let i = rules.length - 1; i >= 0; i--)
    if (rules[i].family === family && rules[i].weight === weight && covers(rules[i], cp)) return rules[i].url;
  return null;
}

/** For scripts/generate-seo.mjs: the head of a product page whose title has Japanese (drawn in M PLUS Rounded 1c 700 from the
 *  Japanese files) turns its font rules on itself instead of waiting for the app, which on a product page starts only after the first
 *  paint: the page's own rules from the start, japanese.css as soon as it has arrived (without holding up the first paint, as
 *  Google's stylesheet did). The browser then asks for the title's files when it lays the page out, as it did with Google's; waiting
 *  for the app made them arrive about 1.4 s later, once the page was drawn in full. The template unchanged for a title without
 *  Japanese, or when the head has Google's fonts (flag off). */
export function titleFonts(template, title, css = readFileSync(FONTS_CSS, "utf8")) {
  if (!template.includes('id="font-rules"')) return template;
  const all = faces(css);
  const japanese = new Set(all.filter((f) => f.subset === "").map((f) => f.url));
  if (![...title].some((ch) => japanese.has(fileFor(all, OWN_WORDS.family, OWN_WORDS.weight, ch)))) return template;
  const [link, style] = FONT_RULES;
  return template
    .replace(new RegExp(`(<link\\b[^>]*\\bid="${link}"[^>]*?) media="print"`), `$1 media="print" onload="this.media = 'all'"`)
    .replace(new RegExp(`(<style\\b[^>]*\\bid="${style}"[^>]*?) media="print"`), '$1 media="all"');
}

/** index.html with the fonts' block for the flag: Google's as written (only the marks taken out), or the shop's own copies. */
export function fontHead(html, on, css = readFileSync(FONTS_CSS, "utf8")) {
  const block = html.match(GOOGLE_BLOCK);
  if (!block) throw new Error('index.html has lost its "fontLoading" marks around the Google Fonts block');
  return html.replace(GOOGLE_BLOCK, () => (on ? selfHostedBlock(css) : block[1]));
}

/** Whether a flag of src/features.ts is on for this build, worked out by features.ts itself with the build's environment. */
export async function featureOn(name, { command, mode }) {
  const env = { ...loadEnv(mode, ROOT, "VITE_"), DEV: command === "serve", PROD: command !== "serve", MODE: mode };
  const out = await build({
    entryPoints: [join(ROOT, "src", "features.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    logLevel: "silent",
    define: { "import.meta.env": JSON.stringify(env) },
  });
  const features = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
  return features.isOn(name);
}

/** The Vite plugin: index.html's font block for this build's "fontLoading" flag, and japanese.css (dev server and builds alike). A build
 *  with the flag off also leaves the shop's own copies out. `flagOn` is for the tests. */
export function fontLoading(flagOn = (config) => featureOn("fontLoading", config)) {
  let on = false;
  let unused = null;
  return {
    name: "font-loading",
    async configResolved(config) {
      on = await flagOn(config);
      unused = !on && config.command === "build" ? resolve(config.root, config.build.outDir, "assets", "fonts") : null;
    },
    configureServer(server) {
      server.middlewares.use(JAPANESE_CSS, (_req, res) => {
        res.setHeader("Content-Type", "text/css");
        res.end(japaneseCss(readFileSync(FONTS_CSS, "utf8")));
      });
    },
    generateBundle() {
      if (on) this.emitFile({ type: "asset", fileName: JAPANESE_CSS.slice(1), source: japaneseCss(readFileSync(FONTS_CSS, "utf8")) });
    },
    // Vite has copied public/ into the output folder by now; only that copy goes, never public/ itself
    writeBundle() {
      if (unused) rmSync(unused, { recursive: true, force: true });
    },
    transformIndexHtml: { order: "pre", handler: (html) => fontHead(html, on) },
  };
}
