import { describe, expect, it } from "vitest";
import { conditionRows } from "./productConditions";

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
