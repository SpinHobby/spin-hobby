import { afterEach, describe, expect, it } from "vitest";
import copy from "../../seo/sections.json";
import { buildTree } from "../categoryTree";
import { storeFormat } from "../format";
import type { ShopCategory } from "../types";
import { categoryCopy, homeCopy, sectionCopy, SECTIONS, seriesCopy } from "./landing";

// scripts/seo-pages.test.mjs expects the same titles and descriptions of the prebuilt pages.
describe("seriesCopy", () => {
  it("has the Japanese title in the text, and in the title when it fits", () => {
    const page = seriesCopy("Jujutsu Kaisen", "jujutsu-kaisen", "呪術廻戦");
    expect(page.title).toBe("Jujutsu Kaisen Merch & Figures in Canada | 呪術廻戦 | Spin Hobby");
    expect(page.description).toBe(
      "Official Jujutsu Kaisen (呪術廻戦) figures, plushies and goods at Spin Hobby, a Canadian anime shop. Authentic and licensed, free shipping over $75.",
    );
    expect(page.intro).toMatch(/^Official Jujutsu Kaisen \(呪術廻戦\) merchandise: /);
    expect(page.h1).toBe("Jujutsu Kaisen merch");
  });

  it("leaves a title that would be cut off in English only", () => {
    const page = seriesCopy("Frieren: Beyond Journey's End", "frieren-beyond-journey-s-end", "葬送のフリーレン");
    expect(page.title).toBe("Frieren: Beyond Journey's End Merch & Figures in Canada | Spin Hobby");
    expect(page.description).toContain("(葬送のフリーレン)");
  });

  it("is in English only without a Japanese title", () => {
    const page = seriesCopy("Vocaloid", "vocaloid");
    expect(page).toEqual(seriesCopy("Vocaloid", "vocaloid", null));
    expect(page.title).toBe("Vocaloid Merch & Figures in Canada | Spin Hobby");
    expect(page.description).toMatch(/^Official Vocaloid figures, /);
    expect(page.intro).toMatch(/^Official Vocaloid merchandise: /);
  });
});

describe("categoryCopy", () => {
  const category = (id: string, name: string, parentId: string | null): ShopCategory => ({ id, name, parentId, sortOrder: 0 });
  const tree = buildTree([
    category("fig", "Figures", null),
    category("scale", "Scale Figures", "fig"),
    category("mini", "Tiny Things", "fig"),
  ]);

  it("uses the words written for the category's address", () => {
    const written = copy.categories.find((c) => c.path === "/category/figures-scale-figures")!;
    expect(categoryCopy(tree, "scale")).toMatchObject({
      h1: "Scale Figures",
      title: written.title,
      description: written.description.replace("{freeShipping}", "$75"),
      intro: written.intro,
      canonical: undefined,
    });
  });

  it("gives any other category the general pattern, and points a section's twin to the section", () => {
    expect(categoryCopy(tree, "mini")).toMatchObject({
      title: "Tiny Things | Authentic Anime Tiny Things in Canada | Spin Hobby",
      description:
        "Shop authentic, officially licensed anime tiny things at Spin Hobby, a Canadian anime shop. Shipped across Canada & the US, free shipping over $75.",
    });
    expect(categoryCopy(tree, "fig").canonical).toBe("/figures");
  });
});

describe("with the shop's free-shipping amount at 0", () => {
  const amount = storeFormat.freeShippingThresholdCents;
  afterEach(() => void (storeFormat.freeShippingThresholdCents = amount));

  it("no description promises free shipping", () => {
    const node = (id: string, name: string, parentId: string | null): ShopCategory => ({ id, name, parentId, sortOrder: 0 });
    const tree = buildTree([node("fig", "Figures", null), node("scale", "Scale Figures", "fig"), node("mini", "Tiny Things", "fig")]);
    const all = () => [
      homeCopy().description,
      ...SECTIONS.map((s) => sectionCopy(s.nav)!.description),
      categoryCopy(tree, "scale").description,
      categoryCopy(tree, "mini").description,
      seriesCopy("Vocaloid", "vocaloid").description,
    ];
    expect(all().filter((text) => /, free shipping over \$75\.$/.test(text)).length).toBeGreaterThan(5);
    storeFormat.freeShippingThresholdCents = 0;
    for (const text of all()) {
      expect(text).not.toMatch(/free shipping|\$|\{/i);
      expect(text).toMatch(/\w\.$/);
    }
  });
});
