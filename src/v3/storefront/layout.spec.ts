import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { DEFAULT_LAYOUT, homeSections, type LayoutSection } from "./layout";

const all = (ids: LayoutSection[]) => ids.map((id) => ({ id, visible: true }));
const order = (sections: ReturnType<typeof homeSections>) => sections.map((s) => s.id);
const website = order(DEFAULT_LAYOUT.sections);
/** The server's own default: "Added this week" before "Under $35", or neither while its FINDS_BLOCKS is off. */
const server: LayoutSection[] = [
  "hero",
  "trust",
  "preorders",
  "lists",
  "series",
  "recent",
  "fresh",
  "under35",
  "shop",
  "sold",
  "about",
  "events",
];
const older = server.filter((id) => id !== "fresh" && id !== "under35");

afterEach(() => vi.restoreAllMocks());

describe("where Added this week stands on the home page", () => {
  /** Only the flags named are on. */
  const flags = (...on: string[]) => vi.spyOn(features, "isOn").mockImplementation((feature) => on.includes(feature));

  it.each([
    ["the website's default", website],
    ["the server's default", server],
    ["a layout saved before the newer blocks, which are then at its end", [...older, "fresh", "under35"] as LayoutSection[]],
  ])("just above the series tiles with %s", (_, ids) => {
    flags("priceEntries");
    const shown = order(homeSections(all(ids)));
    expect(shown.indexOf("fresh")).toBe(shown.indexOf("series") - 1);
    expect(shown.filter((id) => id !== "fresh")).toEqual(ids.filter((id) => id !== "fresh"));
  });

  it("with the events band on too, each in its own place", () => {
    flags("priceEntries", "eventsBand");
    expect(order(homeSections(all(server)))).toEqual([
      "hero",
      "trust",
      "preorders",
      "lists",
      "fresh",
      "series",
      "recent",
      "under35",
      "events",
      "shop",
      "sold",
      "about",
    ]);
  });

  it("stays hidden when the owner hid it", () => {
    flags("priceEntries");
    const shown = homeSections(all(server).map((s) => (s.id === "fresh" ? { ...s, visible: false } : s)));
    expect(shown.filter((s) => s.id === "fresh")).toEqual([{ id: "fresh", visible: false }]);
  });

  it("where the owner put it, even one step from the default", () => {
    flags("priceEntries");
    const others = server.filter((id) => id !== "fresh");
    for (let at = 0; at <= others.length; at++) {
      const ids: LayoutSection[] = [...others.slice(0, at), "fresh", ...others.slice(at)];
      if (ids.join() === server.join()) continue;
      const own = all(ids);
      expect(homeSections(own)).toBe(own);
    }
  });

  it("where it always was once the owner moved another block", () => {
    flags("priceEntries");
    const own = all(["shop", ...server.filter((id) => id !== "shop")]);
    expect(homeSections(own)).toBe(own);
  });

  it("nowhere when the server leaves it out", () => {
    flags("priceEntries");
    expect(order(homeSections(all(older)))).toEqual(older);
  });

  it("where it always was while the flag is off", () => {
    flags("freshRow");
    expect(homeSections(DEFAULT_LAYOUT.sections)).toBe(DEFAULT_LAYOUT.sections);
  });
});

describe("where the events band stands on the home page", () => {
  // the band's own rule, without the one for "Added this week" (above)
  beforeEach(() => {
    vi.spyOn(features, "isOn").mockImplementation((feature) => feature !== "priceEntries");
  });

  it.each([
    ["the website's default", website],
    ["the server's default", server],
    ["the server's default without the newer blocks", older],
    ["a layout saved before the newer blocks, which are then at its end", [...older, "fresh", "under35"] as LayoutSection[]],
  ])("just above the product grid with %s", (_, ids) => {
    const shown = order(homeSections(all(ids)));
    expect(shown.indexOf("events")).toBe(shown.indexOf("shop") - 1);
    expect(shown.filter((id) => id !== "events")).toEqual(ids.filter((id) => id !== "events"));
  });

  it("also when the owner hid other blocks, and hidden when the owner hid it", () => {
    const hidden = (id: LayoutSection) => homeSections(all(server).map((s) => (s.id === id ? { ...s, visible: false } : s)));
    expect(order(hidden("about")).indexOf("events")).toBe(order(hidden("about")).indexOf("shop") - 1);
    expect(hidden("events").filter((s) => s.id === "events")).toEqual([{ id: "events", visible: false }]);
  });

  it("where the owner put it once the order is the owner's own", () => {
    const top = all(["events", ...server.filter((id) => id !== "events")]);
    expect(homeSections(top)).toBe(top);
    const gridFirst = all(["shop", ...server.filter((id) => id !== "shop")]);
    expect(homeSections(gridFirst)).toBe(gridFirst);
  });

  it("where it always was while the flag is off", () => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    expect(homeSections(DEFAULT_LAYOUT.sections)).toBe(DEFAULT_LAYOUT.sections);
  });
});
