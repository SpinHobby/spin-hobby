import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PHOTO_WIDTHS } from "../photo";
import type { PreparedImage } from "./image";
import { DEFAULT_SETTINGS } from "./data";
import { madeSmallerNote, PHOTO_SIZES, shopPhotoSide } from "./photoSize";

const image = (extra: Partial<PreparedImage> = {}): PreparedImage => ({
  blob: new Blob(["x"]),
  dataUrl: "",
  type: "image/webp",
  width: 3072,
  height: 2048,
  originalBytes: 1,
  ...extra,
});

describe("the shop's photo size", () => {
  it("is the one chosen, and none until then or with a server that has no such setting", () => {
    expect(shopPhotoSide({ ...DEFAULT_SETTINGS, photo_max_side: 2048 })).toBe(2048);
    expect(shopPhotoSide({ ...DEFAULT_SETTINGS, photo_max_side: null })).toBeNull();
    expect(shopPhotoSide(DEFAULT_SETTINGS)).toBeNull();
  });

  it("is a width the product page can ask for, whichever is chosen", () => {
    for (const { side } of PHOTO_SIZES) expect(PHOTO_WIDTHS).toContain(side);
  });

  it("the prebuilt pages preload the same widths as the page asks for", () => {
    const script = readFileSync("scripts/generate-seo.mjs", "utf8");
    expect(script).toContain(`const PHOTO_WIDTHS = [${PHOTO_WIDTHS.join(", ")}];`);
  });
});

describe("madeSmallerNote", () => {
  it("says nothing about a photo kept as asked", () => {
    expect(madeSmallerNote(image())).toBe("");
    expect(madeSmallerNote(image(), { width: 3072, height: 2048 })).toBe("");
  });

  it("says what was lowered to stay under the upload limit", () => {
    expect(madeSmallerNote(image({ fitted: "quality" }))).toMatch(/^Saved at a lower quality.*3072 × 2048 px/);
    expect(madeSmallerNote(image({ fitted: "size" }))).toMatch(/^Made smaller to stay under 5 MB/);
  });

  it("gives the size in Square when the server had to make it smaller still", () => {
    expect(madeSmallerNote(image({ width: 4096, height: 2000, fitted: "quality" }), { width: 3072, height: 1500 })).toBe(
      "Made smaller to fit Square's limit: 3072 × 1500 px.",
    );
  });
});
