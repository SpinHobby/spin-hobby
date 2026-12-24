// The site's Content-Security-Policy: which addresses a page of spinhobby.com may load code, styles, pictures, frames and
// connections from. The storefront and the admin share one origin, and shoppers' and staff's sign-ins are kept in localStorage
// (src/lib/api.ts), so a script injected into any page could read them; this policy is what stops such a script from running.
//
// Last step of `npm run build` (after scripts/generate-seo.mjs): reads every page in dist/, hashes the few inline scripts and
// inline event handlers they carry (so those, and only those, may run), and adds the policy to dist/_headers for every address.
// It is written at build time, not in netlify.toml, because the API's address differs between the live site and staging, and
// because the hashes must match the pages exactly as built.
//
// Report-only for now: browsers load everything as before and send what the policy would have blocked to the API
// (POST /csp-reports, logged as "CSP" in the server's logs). See docs/SECURITY.md for how to read the reports and when to
// switch ENFORCE to true. `node scripts/csp.mjs --print` shows the policy for the current settings without writing anything.

import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";

/** false: browsers only report what would be blocked (Content-Security-Policy-Report-Only). true: browsers block it. */
export const ENFORCE = false;

/**
 * The API's origin, read the way the app reads VITE_API_URL: Vite's production .env files (.env, .env.production, .env.local,
 * .env.production.local), with the environment winning, so the policy always allows the API the build was made for.
 * Keep the default in step with DEFAULT_API in src/lib/api.ts (and scripts/generate-seo.mjs).
 */
export const apiOrigin = (env = { ...loadEnv("production", process.cwd(), "VITE_"), ...process.env }) =>
  new URL(env.VITE_API_URL || "https://api.spinhobby.com").origin;

/** Square's CDN for its card form's code, styles, fonts and pictures (live and sandbox), as Square's CSP guidance lists it. */
const SQUARE_CDN = "https://*.squarecdn.com";
const PAYPAL = ["https://www.paypal.com", "https://www.sandbox.paypal.com"];

/**
 * Where products' 3D model files (.glb) may be fetched from. The 3D viewer downloads the file with fetch, so its host must be in
 * connect-src or the viewer fails once the policy is enforced. Staff paste the model's address in the admin and the server accepts
 * any https address, so this is the one place the shop's model host is named: the shop's own Supabase Storage. A model kept anywhere
 * else needs its host added here before the policy is enforced (docs/SECURITY.md, "3D models").
 */
export const MODEL_HOSTS = ["https://*.supabase.co"];

/**
 * Every source the site needs, with the reason, per directive. "{api}" is the API's origin and "{hashes}" the inline code found in
 * the built pages. Square's entries follow the hosts Square's Web Payments SDK CSP guidance lists, and PayPal's the hosts its buttons
 * use; neither payment form can be loaded in a local test, so watch the reports after a real checkout before enforcing.
 */
export const SOURCES = {
  "default-src": [["'self'", "anything not listed below: only this site"]],
  "script-src": [
    ["'self'", "the app's own code (assets/build/), including the parts loaded on demand"],
    ["{hashes}", "the inline scripts in the pages' head (the theme chosen before the first paint), each by its exact hash"],
    ["'unsafe-hashes'", "lets the hashed inline event handler run (the Google Fonts stylesheet's onload, index.html); no other handler"],
    ["'wasm-unsafe-eval'", "WebAssembly only (not eval): the admin's barcode scanner (zxing), HEIC photos, the Gleamshelf editor"],
    [SQUARE_CDN, "Square's card form (src/v3/checkout/Payments.tsx), live and sandbox, from Square's CDN"],
    ["https://js.squareup.com", "Square's payment SDK, as Square's CSP guidance lists"],
    ["https://js.squareupsandbox.com", "the same, for Square's sandbox (staging)"],
    ["https://*.cardinalcommerce.com", "3-D Secure card checks that Square's form runs for some cards"],
    ["https://pay.google.com", "Google Pay, offered through Square's form"],
    ...PAYPAL.map((s) => [s, "PayPal's buttons, when PayPal is the shop's payment provider"]),
    ["https://www.paypalobjects.com", "the rest of PayPal's button code"],
    ["https://www.youtube.com", "the YouTube player API for the home page's playlist (src/v3/storefront/ShopPlaylist.tsx)"],
  ],
  "style-src": [
    ["'self'", "the app's own stylesheets"],
    [
      "'unsafe-inline'",
      "style attributes and <style> blocks: PayPal's buttons and Square's form add their own, and so do the app's progress spinner and the 3D viewer, and with flag fontLoading on every page's head carries the fonts' rules (scripts/font-loading.mjs); styles cannot run code",
    ],
    [
      "https://fonts.googleapis.com",
      "the Google Fonts stylesheet (index.html while flag fontLoading is off, the Clover theme's heading font, and the Gleamshelf editor's font picker)",
    ],
    [SQUARE_CDN, "Square's card form styles"],
  ],
  "font-src": [
    ["'self'", "fonts bundled with the app, and the shop's own copies of its two typefaces (public/assets/fonts, flag fontLoading)"],
    ["data:", "fonts embedded in stylesheets"],
    ["https://fonts.gstatic.com", "the Google Fonts files (the same three users as fonts.googleapis.com above)"],
    [SQUARE_CDN, "Square's card form fonts"],
    ["https://d1g145x70srn7h.cloudfront.net", "Square's font host, as Square's CSP guidance lists"],
  ],
  "img-src": [
    ["'self'", "the site's own pictures, and Netlify's image service (/.netlify/images), which serves Square's photos from here"],
    ["data:", "small pictures written into the code and the admin's canvases"],
    ["blob:", "photos being edited or uploaded in the admin, and pictures made in the browser"],
    ["{api}", "pictures the API serves (product photos on a background, local sample photos)"],
    ["https://items-images-production.s3.us-west-2.amazonaws.com", "Square's product photos"],
    ["https://items-images-sandbox.s3.us-west-2.amazonaws.com", "Square's sandbox product photos (staging)"],
    ["https://*.supabase.co", "photos uploaded through the admin (Supabase Storage)"],
    ["https://i.ytimg.com", "the playlist's video thumbnails"],
    ["https://cdn.polyhaven.com", "the admin's background textures (Poly Haven)"],
    [SQUARE_CDN, "Square's card form pictures (card brands)"],
    ["https://*.paypal.com", "PayPal's button pictures"],
    ["https://www.paypalobjects.com", "PayPal's button pictures"],
    ["https://www.gstatic.com", "the Google Pay button"],
  ],
  "connect-src": [
    ["'self'", "the site's own files"],
    ["{api}", "the Spin Hobby API: the catalogue, cart, checkout, accounts, the admin, and the site's own analytics and error reports"],
    ["https://pci-connect.squareup.com", "Square's card form sends the card to Square"],
    [SQUARE_CDN, "Square's card form fetching its own files from Square's CDN"],
    ["https://pci-connect.squareupsandbox.com", "the same, in Square's sandbox"],
    ["https://*.squareup.com", "Square's form and wallets talking to Square, as Square's CSP guidance lists"],
    ["https://*.squareupsandbox.com", "the same, in Square's sandbox"],
    ["https://*.cardinalcommerce.com", "3-D Secure card checks"],
    ["https://o160250.ingest.sentry.io", "Square's form reporting its own errors to Square"],
    ["https://pay.google.com", "Google Pay, through Square's form"],
    ["https://www.youtube.com", "the playlist's track titles (oEmbed, src/v3/storefront/ShopPlaylist.tsx)"],
    ...PAYPAL.map((s) => [s, "PayPal's buttons"]),
    ["https://www.paypalobjects.com", "PayPal's buttons"],
    ...MODEL_HOSTS.map((s) => [s, "products' 3D model files (.glb), which the 3D viewer downloads with fetch (MODEL_HOSTS)"]),
    ["blob:", "the pictures inside a 3D model file: the 3D viewer unpacks them in the browser and reads each one back with fetch"],
    ["https://api.polyhaven.com", "the admin's list of background textures"],
    ["https://huggingface.co", "the Gleamshelf editor's on-device models (background removal, upscaling, text reading), admin only"],
    ["https://*.huggingface.co", "where Hugging Face sends those model downloads"],
    ["https://*.hf.co", "the same (Hugging Face's download hosts)"],
    ["https://storage.googleapis.com", "the Gleamshelf editor's pose and face models (MediaPipe), admin only"],
  ],
  "frame-src": [
    ["'self'", "the admin's document previews"],
    ["blob:", "the admin's document previews made in the browser (Audit)"],
    ["https://www.youtube-nocookie.com", "the playlist's video player (privacy-enhanced YouTube)"],
    ["https://www.youtube.com", "the same player, where YouTube sends it"],
    [SQUARE_CDN, "Square's card form fields"],
    ["https://*.squareup.com", "Square's wallets and checks"],
    ["https://*.squareupsandbox.com", "the same, in Square's sandbox"],
    ["https://*.cardinalcommerce.com", "3-D Secure card checks"],
    ["https://pay.google.com", "Google Pay, through Square's form"],
    ...PAYPAL.map((s) => [s, "PayPal's buttons and its pay window"]),
  ],
  "worker-src": [
    ["'self'", "the app's own background workers (photo blending)"],
    ["blob:", "workers the 3D viewer and the Gleamshelf editor start from code they hold"],
  ],
  "object-src": [["'none'", "no plug-ins (Flash, Java) ever"]],
  "base-uri": [["'self'", "an injected <base> tag cannot send the app's relative addresses elsewhere"]],
  "frame-ancestors": [["'self'", "no other site may show the shop in a frame (also sent, enforced, from netlify.toml)"]],
};

// The browser hashes the text as its HTML parser reads it, which turns every CR LF (and lone CR) into LF: a page saved with Windows line
// endings must hash the same as on Netlify.
const sha256 = (text) => `'sha256-${createHash("sha256").update(text.replace(/\r\n?/g, "\n"), "utf8").digest("base64")}'`;

const decodeEntities = (s) =>
  s.replace(/&(amp|quot|apos|#39|lt|gt);/g, (_, e) => ({ amp: "&", quot: '"', apos: "'", "#39": "'", lt: "<", gt: ">" })[e]);

/** Types of <script> that browsers run (a JSON-LD block and the like is data, which the policy does not cover). */
const RUNS = /^(|text\/javascript|application\/javascript|module)$/i;

/** The hashes of a page's inline scripts and inline event handlers (onload="…"), as the policy names them. */
export function inlineHashes(html) {
  const scripts = new Set();
  const handlers = new Set();
  const withoutScripts = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (_, attrs, body) => {
    const type = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(attrs)?.[1] ?? "";
    if (!/\bsrc\s*=/i.test(attrs) && RUNS.test(type) && body.length) scripts.add(sha256(body));
    return "<script>";
  });
  for (const [tag] of withoutScripts.matchAll(/<[a-zA-Z][^>]*>/g))
    for (const m of tag.matchAll(/\s(on[a-z]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) handlers.add(sha256(decodeEntities(m[2] ?? m[3])));
  return { scripts, handlers };
}

/** The policy as one header value. `hashes` is { scripts, handlers } from inlineHashes, merged over every page. */
export function buildPolicy({ api, hashes, reportUri = `${api}/csp-reports`, enforce = ENFORCE }) {
  const inline = [...hashes.scripts, ...hashes.handlers].sort();
  // Browsers ignore frame-ancestors in a report-only policy (Chrome says so in the console); netlify.toml already enforces it.
  const entries = Object.entries(SOURCES).filter(([name]) => enforce || name !== "frame-ancestors");
  const directives = entries.map(([name, sources]) => {
    const list = sources.flatMap(([s]) => (s === "{api}" ? [api] : s === "{hashes}" ? inline : [s]));
    // 'unsafe-hashes' is only needed while a page has an inline event handler
    const used = hashes.handlers.size ? list : list.filter((s) => s !== "'unsafe-hashes'");
    return `${name} ${[...new Set(used)].join(" ")}`;
  });
  return [...directives, `report-uri ${reportUri}`].join("; ");
}

export const headerName = (enforce = ENFORCE) => (enforce ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only");

/** dist/_headers with the policy for every address, keeping what is already there (staging's noindex header). */
export function withPolicy(headersFile, name, policy) {
  const line = `  ${name}: ${policy}`;
  const lines = headersFile.split(/\r?\n/).filter((l) => !l.startsWith(`  ${name}:`));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const all = lines.indexOf("/*");
  if (all >= 0) lines.splice(all + 1, 0, line);
  else lines.push("/*", line);
  return `${lines.join("\n")}\n`;
}

async function htmlFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await htmlFiles(path)));
    else if (entry.name.endsWith(".html")) out.push(path);
  }
  return out;
}

/** Inline code is allowed one hash at a time; a few is normal (index.html's head, copied into every page). */
const MAX_INLINE = 6;

async function main() {
  const dist = join(process.cwd(), "dist");
  const hashes = { scripts: new Set(), handlers: new Set() };
  const files = await htmlFiles(dist);
  if (!files.length) throw new Error("No pages in dist/: run the build first.");
  for (const file of files) {
    const found = inlineHashes(await readFile(file, "utf8"));
    found.scripts.forEach((h) => hashes.scripts.add(h));
    found.handlers.forEach((h) => hashes.handlers.add(h));
  }
  if (hashes.scripts.size + hashes.handlers.size > MAX_INLINE)
    throw new Error(
      `The pages carry ${hashes.scripts.size + hashes.handlers.size} different inline scripts or handlers; the policy allows each by its hash, ` +
        "so code that differs per page cannot be inline. Move it into the app or a file.",
    );
  const policy = buildPolicy({ api: apiOrigin(), hashes });
  if (process.argv.includes("--print")) {
    console.log(`${headerName()}: ${policy}`);
    return;
  }
  const file = join(dist, "_headers");
  const existing = await readFile(file, "utf8").catch(() => "");
  await writeFile(file, withPolicy(existing, headerName(), policy), "utf8");
  console.log(
    `[csp] ${headerName()} for every page (${files.length} pages, ${hashes.scripts.size} inline scripts, ${hashes.handlers.size} inline handlers), reports to ${apiOrigin()}/csp-reports`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error("[csp] Failed:", error.message);
    process.exitCode = 1;
  });
