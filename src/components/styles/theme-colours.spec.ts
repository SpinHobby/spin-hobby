import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "../..");
// the theme files are where colours are written; the Admin's own stylesheets are left out on purpose: no theme reaches them
const ALLOWED = /^components\/styles\/(tokens|themes|theme-clover)\.scss$|^v3\/admin\//;
const SHEETS = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((file) => file.replace(/\\/g, "/"))
  .filter((file) => file.endsWith(".scss") && !ALLOWED.test(file));

/** The colours a stylesheet writes itself, each as "line: colour". Comments do not count, nor the #000 of a mask, which only means "keep". */
function writtenColours(source: string) {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ""))
    .replace(/(^|[ \t])\/\/.*$/gm, "")
    .replace(/mask(-image)?:[^;]*;/g, (mask) => mask.replace(/#000\b/g, ""));
  return code
    .split("\n")
    .flatMap((line, i) => Array.from(line.matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/gi), (match) => `${i + 1}: ${match[0]}`));
}

describe("writtenColours", () => {
  it.each([
    ["a { color: #fff; }", ["1: #fff"]],
    ["a {\r\n  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1), 0 0 0 1px #1D2A53;\r\n}", ["2: rgba(", "2: #1D2A53"]],
    ["/* one\ntwo #fff */\na { color: rgb(1 2 3); }", ["3: rgb("]],
    ["a { background: #000; }", ["1: #000"]],
    ["a { mask-image: linear-gradient(#fff, #000); }", ["1: #fff"]],
  ])("finds the colours in %j", (source, found) => {
    expect(writtenColours(source)).toEqual(found);
  });

  it.each([
    "a { color: var(--text); }",
    "// see #119 to #127",
    "a { color: red; } // was #fff",
    "a { -webkit-mask-image: linear-gradient(90deg, transparent, #000 40%); }",
    "a { mask: linear-gradient(\n  #000 0,\n  transparent\n); }",
    '.a-#{$id} { background: url("http://www.w3.org/2000/svg"); }',
  ])("leaves %j alone", (source) => {
    expect(writtenColours(source)).toEqual([]);
  });
});

describe("the shop's stylesheets take their colours from the theme files", () => {
  it("looks at the shop's stylesheets", () => {
    expect(SHEETS).toEqual(expect.arrayContaining(["v3/storefront/storefront.scss", "v3/checkout/checkout.scss", "v3/siteFooter.scss"]));
  });

  it.each(SHEETS)("%s", (file) => {
    expect(writtenColours(readFileSync(join(SRC, file), "utf8"))).toEqual([]);
  });
});
