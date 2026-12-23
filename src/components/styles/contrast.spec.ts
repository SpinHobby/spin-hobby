import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8").replace(/\r\n/g, "\n");
const tokens = read("tokens.scss");
const themes = read("themes.scss");

/** The colour tokens written in the block that starts with `opening`. */
function colours(source: string, opening: string) {
  const start = source.indexOf(opening);
  const block = source.slice(start, source.indexOf("\n}", start));
  return Object.fromEntries(Array.from(block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g), (m) => [m[1], m[2]]));
}

const light = colours(tokens, "\n.sh {");
const adminDark = { ...light, ...colours(tokens, '\nhtml[data-theme="dark"] .sh {') };
const SETS = { light, "admin dark": adminDark, "shop dark": { ...adminDark, ...colours(themes, "@mixin classic-dark {") } };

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
