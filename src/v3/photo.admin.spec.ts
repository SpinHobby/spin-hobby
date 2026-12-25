import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { adminPhoto, adminResized, photo, resized } from "./photo";

const STORAGE = "https://zmlltsytckexrmybvnof.supabase.co/storage/v1/object/public";
const SQUARE = "https://items-images-production.s3.us-west-2.amazonaws.com/files/abc/original.jpeg";
const DRAFT = `${STORAGE}/product-images/imports/2026-12/0b5c9a52-7f0e-4c55-9b43-0c8f7f9f6a11.png`;
const through = (url: string, width: number) => `/.netlify/images?url=${encodeURIComponent(url)}&w=${width}&fm=webp&q=78`;

/** Addresses the image service must never be asked for: not the shop's, or not its public product photos. */
const NOT_OURS = {
  "a maker's photo on another site": "https://www.goodsmile.example/photos/figure.jpg",
  "another project's storage": DRAFT.replace("zmlltsytckexrmybvnof", "abcdefghijklmnopqrst"),
  "another folder of the shop's storage": `${STORAGE}/product-models/2026-12/a.png`,
  "a file that is not public": DRAFT.replace("/public/", "/sign/"),
  "a way out of the folder": `${STORAGE}/product-images/../product-models/a.png`,
  "a coded way out of the folder": `${STORAGE}/product-images/%2e%2e/product-models/a.png`,
  "a file that is not a photo": `${STORAGE}/product-images/imports/a.svg`,
  "the shop's address inside another one": `https://elsewhere.example/?u=${DRAFT}`,
  "a local upload": "http://localhost:8080/uploads/imports/2026-12/a.png",
};

describe("adminResized", () => {
  it("shrinks the photos in the shop's own storage, and Square's as the shop's pages do", () => {
    expect(adminResized(DRAFT, 192)).toBe(through(DRAFT, 192));
    expect(adminResized(SQUARE, 192)).toBe(resized(SQUARE, 192));
  });
  it.each(Object.entries(NOT_OURS))("leaves %s as it is", (_, url) => {
    expect(adminResized(url, 192)).toBe(url);
  });
});

describe("the shop's pages", () => {
  it("shrink Square's photos only, as before", () => {
    expect(photo(SQUARE, 400).src).toBe(through(SQUARE, 400));
    expect(photo(DRAFT, 400).src).toBe(DRAFT);
  });
});

describe("adminPhoto", () => {
  it("shows the original when the shrunk copy does not load, and does not try again when that fails too", () => {
    const { src, onError } = adminPhoto(DRAFT, 192);
    const img = document.createElement("img");
    const failed = { currentTarget: img } as unknown as Parameters<typeof onError>[0];
    img.setAttribute("src", src);
    onError(failed);
    expect(img.getAttribute("src")).toBe(DRAFT);
    img.setAttribute = () => expect.unreachable("the original was asked for again");
    onError(failed);
  });
});

describe("netlify.toml", () => {
  // the patterns are written as JSON strings too, so no TOML reader is needed
  const toml = readFileSync(join(import.meta.dirname, "../../netlify.toml"), "utf8");
  const listed = /remote_images = \[([^]*?)\n\s*\]/.exec(toml)![1].match(/"(?:[^"\\]|\\.)*"/g)!;
  const allowed = (url: string) => listed.some((pattern) => new RegExp(JSON.parse(pattern) as string).test(url));

  it("lets the image service fetch what the admin asks it for", () => {
    expect(allowed(DRAFT)).toBe(true);
    expect(allowed(SQUARE)).toBe(true);
  });
  it.each(Object.entries(NOT_OURS))("does not allow %s", (_, url) => {
    expect(allowed(url)).toBe(false);
  });
});
