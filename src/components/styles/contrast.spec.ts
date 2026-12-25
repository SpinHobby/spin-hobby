import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8").replace(/\r\n/g, "\n");
const tokens = read("tokens.scss");
const themes = read("themes.scss");

/** The block of a stylesheet that starts with `opening`. */
function blockOf(source: string, opening: string) {
  const start = source.indexOf(opening);
  return source.slice(start, source.indexOf("\n}", start));
}
/** The colour tokens written in the block that starts with `opening`. */
const colours = (source: string, opening: string) =>
  Object.fromEntries(Array.from(blockOf(source, opening).matchAll(/--([\w-]+): (#[0-9a-f]{6});/g), (m) => [m[1], m[2]]));

const CLASSIC = '\nhtml[data-shop-theme="classic"] .sh,';
const CLASSIC_DARK = "@mixin classic-dark {";
const light = colours(tokens, "\n.sh {");
const adminDark = { ...light, ...colours(tokens, '\nhtml[data-theme="dark"] .sh {') };
const shopDark = { ...adminDark, ...colours(themes, CLASSIC_DARK) };
const SETS = { light, "admin dark": adminDark, "shop dark": shopDark };

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** `share` (0 to 1) of one colour over another, as color-mix(in srgb) does it. */
const mix = (a: number[], b: number[], share: number) => a.map((x, i) => x * share + b[i] * (1 - share));
function luminance(rgb: number[]) {
  const [r, g, b] = rgb.map((x) => (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: number[], b: number[]) {
  const [dark, bright] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dark + 0.05);
}

// WCAG 1.4.3: small text needs 4.5 to 1 against what is behind it
describe.each(Object.entries(SETS))("Classic colours, %s", (_name, set) => {
  const c = (token: string) => channels(set[token]);

  // the strongest tints in use: StatusBadge (Feedback.tsx)
  it.each([
    ["red", 0.12],
    ["teal", 0.16],
  ])("%s reads on a tint of itself", (token, share) => {
    expect(contrast(c(token), mix(c(token), c("surface"), share))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["blue", "muted", "red", "teal"])("a label's letters read on a %s fill", (fill) => {
    expect(contrast(c("on-primary"), c(fill))).toBeGreaterThanOrEqual(4.5);
  });
});

/** The see-through panel colour written in the block that starts with `opening`: its colour and how solid it is (0 to 1). */
function glassOf(opening: string) {
  const [red, green, blue, solid] = Array.from(
    blockOf(themes, opening)
      .match(/--glass: rgba\(([^)]+)\)/)![1]
      .split(","),
    Number,
  );
  return { colour: [red, green, blue], solid };
}

// The phone buy bar and the cart drawer (flag classicGlass): anything may pass behind them, and white and black are the worst cases.
// These are the text colours the glass rule in storefront.scss leaves in use on them.
describe.each([
  ["light", { ...light, ...colours(themes, CLASSIC) }, glassOf(CLASSIC)],
  ["dark", shopDark, glassOf(CLASSIC_DARK)],
])("Classic glass, %s", (_name, set, glass) => {
  it("lets the page show through", () => {
    expect(glass.solid).toBeLessThan(0.9);
  });

  it.each(["text", "text2", "blue", "glass-red", "glass-teal"])("%s reads over a light and a dark photo", (token) => {
    for (const photo of [
      [255, 255, 255],
      [0, 0, 0],
    ]) {
      expect(contrast(channels(set[token]), mix(glass.colour, photo, glass.solid))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
