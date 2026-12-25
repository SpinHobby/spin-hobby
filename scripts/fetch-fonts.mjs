// The shop's own copies of its two typefaces, M PLUS Rounded 1c (700, 800: headings, prices) and Plus Jakarta Sans (400 to 800:
// everything else), as Google Fonts serves them: the same files, cut into the same character ranges, under the same rules. Feature
// flag "fontLoading" (src/features.ts, scripts/font-loading.mjs) has the site load them from here instead of from Google.
//
// Run by hand only when the fonts should change (`node scripts/fetch-fonts.mjs`): it asks Google for the stylesheet a current Chrome
// gets (woff2 files), downloads every file into public/assets/fonts/<family>/<version>/ and writes public/assets/fonts/fonts.css with
// the addresses pointing here. netlify.toml lets browsers keep /assets/fonts/* for a year, so a file there must never change under the
// same name: Google puts the font's version in the address (v22), so a new version lands in a new folder; delete the old folder once
// fonts.css no longer names it. The fonts are under the SIL Open Font License 1.1: the licences sit beside them (OFL-*.txt).

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FAMILIES = "family=M+PLUS+Rounded+1c:wght@700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "assets", "fonts");

const css = await (
  await fetch(`https://fonts.googleapis.com/css2?${FAMILIES}`, {
    // as a browser asks: without a language Google answers with one file per weight instead of Plus Jakarta Sans's variable file
    headers: { "user-agent": CHROME, "accept-language": "en" },
  })
).text();
const urls = [...new Set([...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/s\/[^)]+\.woff2)\)/g)].map((m) => m[1]))];
if (!urls.length || /fonts\.gstatic\.com\/(?!s\/)/.test(css))
  throw new Error(`Not the woff2 files a browser gets in Google's answer:\n${css.slice(0, 500)}`);
const local = (url) => `/assets/fonts/${url.slice("https://fonts.gstatic.com/s/".length)}`;

let done = 0;
const queue = [...urls];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let url; (url = queue.shift());) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      const file = join(OUT, local(url).slice("/assets/fonts/".length));
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, Buffer.from(await r.arrayBuffer()));
      done++;
    }
  }),
);
const head = `/* Written by scripts/fetch-fonts.mjs from Google Fonts (${FAMILIES}). Do not edit by hand. SIL Open Font License 1.1: OFL-*.txt beside this file. */\n`;
await writeFile(join(OUT, "fonts.css"), head + css.split("https://fonts.gstatic.com/s/").join("/assets/fonts/"));
console.log(`${done} font files and fonts.css written to ${OUT}`);
