import { describe, expect, it } from "vitest";
import { conditionRows, showsActualBox } from "./productConditions";

/** What the details table shows: it leaves out a row with no value. */
const shown = (p: Parameters<typeof conditionRows>[0]) => conditionRows(p).filter(([, value]) => value);

describe("a product page's condition rows", () => {
  it("say the item's condition and its box's in words", () => {
    expect(shown({ condition: "like_new", boxCondition: "no_box" })).toEqual([
      ["Condition", "Like new"],
      ["Box condition", "No box"],
    ]);
  });

  it("leave out what staff have not said, or a server without the fields does not send", () => {
    expect(shown({ condition: null, boxCondition: "sealed" })).toEqual([["Box condition", "Sealed"]]);
    expect(shown({})).toEqual([]);
  });

  it("leave out a value this version has no words for", () => {
    expect(shown({ condition: "refurbished", boxCondition: "" })).toEqual([]);
  });
});

describe("the promise that the photos show the actual sealed box", () => {
  const one: Parameters<typeof showsActualBox>[0] = {
    images: ["/photos/box.jpg"],
    photosShowBox: true,
    boxCondition: "sealed",
    stockCount: 1,
    status: "low",
    priceCents: 1500,
  };

  it("is made for the one sealed item in stock that staff marked", () => {
    expect(showsActualBox(one)).toBe(true);
    expect(showsActualBox({ ...one, status: "in" })).toBe(true);
  });

  it.each<[string, Partial<typeof one>]>([
    ["staff did not mark", { photosShowBox: false }],
    ["an older server sends no mark for", { photosShowBox: undefined }],
    ["has an opened box", { boxCondition: "opened" }],
    ["has no box condition", { boxCondition: null }],
    ["has no photos", { images: [] }],
    ["has two in stock", { stockCount: 2 }],
    ["has an unknown stock", { stockCount: null }],
    ["is sold out", { status: "out", stockCount: 0 }],
    ["cannot be bought though one is left", { status: "closed" }],
    ["is a pre-order", { status: "pre" }],
    ["has no online price", { priceCents: 0 }],
  ])("is not made for an item that %s", (_, change) => {
    expect(showsActualBox({ ...one, ...change })).toBe(false);
  });
});
