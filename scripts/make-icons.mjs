// Generates the home-screen icons (issue #72) from the official chibi art — never by hand, same rule as
// public/assets/mascot/README.md. Source: public/assets/transparent mascot chibi rotated.png (776x918), already
// trimmed to its drawing (no padding to speak of), composited onto a full-bleed navy square (--primary, tokens.scss).
//
// Run after the source art changes: `npm run icons`. The PNGs it writes are committed, so the build and CI never
// run this script.
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SOURCE = join(ROOT, "public/assets/transparent mascot chibi rotated.png");
const OUT_DIR = join(ROOT, "public/icons");

const NAVY = "#1D2A53"; // --primary, src/components/styles/tokens.scss

/**
 * The chibi scaled to fit `coverage` of a `size`x`size` navy square (no baked-in corner rounding: every platform
 * applies its own mask).
 */
async function icon(size, coverage, fileName) {
  const inner = Math.round(size * coverage);
  const mascot = await sharp(SOURCE)
    .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: NAVY } })
    .composite([{ input: mascot, gravity: "centre" }])
    .png()
    .toFile(join(OUT_DIR, fileName));
}

await mkdir(OUT_DIR, { recursive: true });

// manifest.json: the small and large "any" icons.
await icon(192, 0.78, "icon-192.png");
await icon(512, 0.78, "icon-512.png");
// manifest.json "maskable": Android crops to a circle, so the drawing stays inside the 80% safe zone.
await icon(512, 0.6, "icon-512-maskable.png");
// index.html apple-touch-icon: iOS's squircle mask; solid background because iOS fills transparency with black.
await icon(180, 0.83, "apple-touch-icon.png");

console.log(`Wrote icon-192.png, icon-512.png, icon-512-maskable.png, apple-touch-icon.png to ${OUT_DIR}`);
