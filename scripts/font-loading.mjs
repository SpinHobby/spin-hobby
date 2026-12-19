// Feature flag "fontLoading" (src/features.ts): where the site's two typefaces come from. Off: Google Fonts, as before (index.html's
// block between the "fontLoading" marks). On: the shop's own copies in public/assets/fonts (scripts/fetch-fonts.mjs), the same files
// cut into the same character ranges under the same rules, so every character is drawn from the same file as before. What changes is
// when the browser learns about them, so that the page is not laid out again and again as font files arrive:
//  - the rules for everything but Japanese (and for the few Japanese characters of the shop's own words drawn in the display face)
//    are written into the page itself, about 4 KB compressed, so they are there for the page's very first layout;
//  - the two files every page's first screen draws with (Latin in Plus Jakarta Sans, and in M PLUS Rounded 1c 700) are asked for at
//    once, beside the code, so they are usually in before that first layout;
//  - the rules for the other Japanese characters (product titles...) come in one stylesheet that does not hold up the first paint,
//    as Google's whole 240 KB stylesheet did before; a page with no Japanese downloads no Japanese font file.
// Google's order is kept (Japanese rules before the others, which win where both list a character): japanese.css's <link> sits
// before the page's <style>, and the order of the rules, not the order they arrive in, decides.
//
// The flag decides the page's <head>, which is plain HTML, so it is applied when the HTML is built (the Vite plugin below), not in
// the app's code: each build (npm run dev, staging, the live site) gets the head its flag says. scripts/generate-seo.mjs then copies
// that head into every page.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { loadEnv } from "vite";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FONTS_CSS = join(ROOT, "public", "assets", "fonts", "fonts.css");
export const JAPANESE_CSS = "/assets/fonts/japanese.css";

/** index.html's Google Fonts block, between these two marks. */
export const GOOGLE_BLOCK = /[ \t]*<!-- fontLoading: Google Fonts -->\r?\n([\s\S]*?)[ \t]*<!-- \/fontLoading -->\r?\n/;

/** The faces drawn on every page's first screen, asked for at once (Google's names for the character ranges, as in fonts.css). */
const PRELOAD = [
  { family: "Plus Jakarta Sans", weight: "400", subset: "latin" },
  { family: "M PLUS Rounded 1c", weight: "700", subset: "latin" },
];

/** Japanese characters of the shop's own words in the display face (700): the arrow of the home page's promotion titles and the
 *  pre-order row's 予約受付中 (src/v3/storefront/Storefront.tsx). Their rules go in the page, so the home page asks for their files
 *  at its first layout. Only a matter of speed: a character left out here still shows, from japanese.css. */
export const OWN_WORDS = { family: "M PLUS Rounded 1c", weight: "700", text: "→予約受付中" };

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

/** The head for the shop's own copies (see the top of this file). */
export function selfHostedBlock(css) {
  const { inPage } = split(css);
  const preloads = PRELOAD.map((p) => {
    const face = inPage.find((f) => f.family === p.family && f.weight === p.weight && f.subset === p.subset);
    if (!face) throw new Error(`fonts.css has no ${p.family} ${p.weight} ${p.subset}: run node scripts/fetch-fonts.mjs`);
    return `    <link rel="preload" as="font" type="font/woff2" href="${face.url}" crossorigin />\n`;
  });
  // japanese.css may be kept for a year (netlify.toml), so its address changes with its content
  const href = `${JAPANESE_CSS}?v=${createHash("sha256").update(japaneseCss(css)).digest("hex").slice(0, 10)}`;
  return `${preloads.join("")}    <link
      rel="preload"
      as="style"
      href="${href}"
      onload="
        this.onload = null;
        this.rel = 'stylesheet';
      "
    />
    <noscript>
      <link rel="stylesheet" href="${href}" />
    </noscript>
    <style>
      ${inPage.map((f) => f.rule).join("\n      ")}
    </style>
`;
}

/** japanese.css: the Japanese rules the page does not carry itself. */
export const japaneseCss = (css) =>
  `/* scripts/font-loading.mjs, from fonts.css: the Japanese ranges of M PLUS Rounded 1c. */\n${split(css)
    .later.map((f) => f.rule)
    .join("\n")}\n`;

/** For scripts/generate-seo.mjs: the home page's head asks for the files of the shop's own words (OWN_WORDS) at once, after everything
 *  else it needs, so they are in before the rows that draw them, instead of each arriving afterwards and making the browser lay the
 *  whole page out again. Home only: no other page draws them. Nothing when the page's head has Google's fonts (flag off). */
export function homeFontPreloads(template, css = readFileSync(FONTS_CSS, "utf8")) {
  if (!template.includes(JAPANESE_CSS)) return "";
  return split(css)
    .inPage.filter((f) => f.subset === "")
    .map((f) => `<link rel="preload" as="font" type="font/woff2" href="${f.url}" crossorigin fetchpriority="low" />`)
    .join("\n    ");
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

/** The Vite plugin: index.html's font block for this build's "fontLoading" flag, and japanese.css (dev server and builds alike). */
export function fontLoading() {
  let on = false;
  return {
    name: "font-loading",
    async configResolved(config) {
      on = await featureOn("fontLoading", config);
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
    transformIndexHtml: { order: "pre", handler: (html) => fontHead(html, on) },
  };
}
