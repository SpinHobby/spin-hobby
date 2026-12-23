import { describe, expect, it } from "vitest";
import type { Product } from "../types";
import { relatedPicks, relatedSearches } from "./relatedPicks";

function product(id: string, overrides: Partial<Product> = {}): Product {
  return {
    id,
    variationId: `${id}-v`,
    name: id,
    series: null,
    character: null,
    category: null,
    images: [],
    priceCents: 1000,
    compareAtCents: null,
    currency: "CAD",
    status: "in",
    stockCount: null,
    releaseMonth: null,
    orderByDate: null,
    rank: null,
    maxPerCustomer: null,
    ...overrides,
  };
}
const ids = (items: Product[]) => items.map((x) => x.id);
const many = (prefix: string, count: number, overrides: Partial<Product>) =>
  Array.from({ length: count }, (_, i) => product(`${prefix}${i + 1}`, overrides));

const yura = product("NL6VUD", {
  series: "Yura Series",
  character: "Yura",
  categoryId: "figures",
  manufacturer: "Maker",
  productLine: "Line",
});

describe("relatedSearches", () => {
  it("asks for the closest ties first and never for the whole shop", () => {
    expect(relatedSearches(yura)).toEqual([
      { tie: "series", params: { series: "yura-series" } },
      { tie: "character", params: { q: "Yura" } },
      { tie: "line", params: { q: "Line" } },
      { tie: "maker", params: { q: "Maker" } },
      { tie: "category", params: { categoryId: "figures" } },
    ]);
    expect(relatedSearches(product("A"))).toEqual([]);
  });

  it("searches by name for a series whose name has no address form", () => {
    expect(relatedSearches(product("A", { series: "鬼滅の刃" }))).toEqual([{ tie: "series", params: { q: "鬼滅の刃" } }]);
  });
});

describe("relatedPicks", () => {
  it("leaves out the product itself, whatever the case of its id", () => {
    const items = [product("nl6vud", { series: "Yura Series" }), product("NL6VUD", { series: "Yura Series" })];
    expect(relatedPicks(yura, [{ tie: "series", items }])).toEqual([]);
  });

  it("puts series first (same character before others), then character, line, maker and category", () => {
    const sibling = product("sibling", { series: "Yura Series" });
    const twin = product("twin", { series: "yura series", character: "Yura" });
    const elsewhere = product("elsewhere", { series: "Other", character: "Yura" });
    const picks = relatedPicks(yura, [
      { tie: "category", items: [product("category", { categoryId: "figures" }), sibling] },
      { tie: "maker", items: [product("maker"), sibling] },
      { tie: "line", items: [product("line")] },
      { tie: "character", items: [elsewhere, twin] },
      { tie: "series", items: [sibling, twin] },
    ]);
    expect(ids(picks)).toEqual(["twin", "sibling", "elsewhere", "line"]);
  });

  it("fills with weak ties only up to four, and lets close ones fill the row", () => {
    const weak = many("c", 12, { categoryId: "figures" });
    expect(relatedPicks(yura, [{ tie: "category", items: weak }])).toHaveLength(4);
    const close = many("s", 12, { series: "Yura Series" });
    const picks = relatedPicks(yura, [
      { tie: "series", items: close },
      { tie: "category", items: weak },
    ]);
    expect(ids(picks)).toEqual(ids(close.slice(0, 8)));
  });

  it("drops search results that share nothing: a name that only mentions the character, a category beneath", () => {
    const picks = relatedPicks(yura, [
      { tie: "character", items: [product("mention", { character: "Rem" })] },
      { tie: "category", items: [product("beneath", { categoryId: "scale-figures" })] },
    ]);
    expect(picks).toEqual([]);
  });

  it("leaves out what cannot be bought", () => {
    const items = [
      product("sold", { series: "Yura Series", status: "out" }),
      product("closed", { series: "Yura Series", status: "closed" }),
      product("pre", { series: "Yura Series", status: "pre" }),
    ];
    expect(ids(relatedPicks(yura, [{ tie: "series", items }]))).toEqual(["pre"]);
  });
});
