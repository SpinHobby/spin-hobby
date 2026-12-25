import { describe, expect, it } from "vitest";
import type { GlossaryTerm } from "./glossaryApi";
import { firstByLetter, glossaryHref, searchTerms, slugFromHash, termSlug } from "./glossarySearch";

const term = (name: string, meaning = ""): GlossaryTerm => ({ id: name, term: name, meaning });
const names = (list: GlossaryTerm[]) => list.map((t) => t.term);

describe("glossaryHref", () => {
  it("links to the term's slug", () => {
    expect(glossaryHref("Prize figure")).toBe("/glossary#prize-figure");
    expect(glossaryHref("  Pokémon (series) ")).toBe("/glossary#pokemon-series");
    expect(glossaryHref("1/7 scale")).toBe("/glossary#1-7-scale");
  });

  it("points at the slug the page uses, in any alphabet", () => {
    for (const name of ["Blind box", "Pokémon", "ガチャ"]) {
      const href = glossaryHref(name);
      expect(slugFromHash(href.slice(href.indexOf("#")))).toBe(termSlug(name));
    }
    expect(termSlug("ガチャ")).toBe("ガチャ");
  });
});

describe("slugFromHash", () => {
  it("is empty without a hash or for a malformed one", () => {
    expect(slugFromHash("")).toBe("");
    expect(slugFromHash("#%E0%A4%A")).toBe("");
  });
});

describe("searchTerms", () => {
  const terms = [term("Blind box", "A sealed box."), term("Pokémon", "A series."), term("Scale figure", "Sized to a ratio.")];

  it("ignores case and accents, both ways", () => {
    expect(names(searchTerms(terms, "pokemon"))).toEqual(["Pokémon"]);
    expect(names(searchTerms(terms, "BLÍND"))).toEqual(["Blind box"]);
  });

  it("looks in the meaning too", () => {
    expect(names(searchTerms(terms, "ratio"))).toEqual(["Scale figure"]);
  });

  it("returns everything for an empty search, nothing when none match", () => {
    expect(searchTerms(terms, "  ")).toEqual(terms);
    expect(searchTerms(terms, "xyz")).toEqual([]);
  });
});

describe("firstByLetter", () => {
  it("keeps the first term of each letter, accents dropped, and skips other characters", () => {
    const first = firstByLetter([term("1/7 scale"), term("Éclair"), term("Elf"), term("Prize figure"), term("ガチャ")]);
    expect([...first].map(([letter, t]) => [letter, t.term])).toEqual([
      ["E", "Éclair"],
      ["P", "Prize figure"],
    ]);
  });
});
