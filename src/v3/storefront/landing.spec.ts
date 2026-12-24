import { describe, expect, it } from "vitest";
import copy from "../../seo/sections.json";
import { buildTree } from "../categoryTree";
import type { ShopCategory } from "../types";
import { categoryCopy } from "./landing";

// scripts/seo-pages.test.mjs expects the same titles and descriptions of the prebuilt pages.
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
