import { describe, expect, it } from "vitest";
import { buildTree } from "../categoryTree";
import type { ShopCategory } from "../types";
import { categoryTabs, tabPathOfCategory } from "./navTabs";

const category = (id: string, name: string, sortOrder = 0, parentId: string | null = null): ShopCategory => ({
  id,
  name,
  parentId,
  sortOrder,
});
/** The tabs' names when every category given has one item to buy. */
const namesOf = (categories: ShopCategory[]) =>
  categoryTabs(buildTree(categories), new Map(categories.map((c) => [c.id, 1])))?.map((tab) => tab.name);

describe("categoryTabs", () => {
  it("gives a new top-level category with something to buy a tab to its own address", () => {
    const tree = buildTree([category("keys", "Keychains")]);
    expect(categoryTabs(tree, new Map([["keys", 1]]))).toEqual([{ id: "keys", name: "Keychains", path: "/category/keychains" }]);
  });

  it("gives a category with nothing to buy none, whether its count is 0 or missing", () => {
    const tree = buildTree([category("kits", "Model Kits"), category("mugs", "Mugs")]);
    expect(categoryTabs(tree, new Map([["kits", 0]]))).toEqual([]);
  });

  it("gives a section's twin no second tab", () => {
    expect(namesOf([category("fig", "Figures"), category("media", "Books & Media"), category("kits", "Model Kits")])).toEqual([
      "Model Kits",
    ]);
  });

  it("gives none to another name for a section's kind of item", () => {
    const names = ["Character Goods", "Merchandise", "Merch", "Plush", "Plush Toys", "Plushes", "Trading Card Games", "TCG"];
    expect(namesOf(names.map((name) => category(name, name)))).toEqual([]);
  });

  it("adds only Toys & Puzzles to the fixed tabs for the API's standard tree", () => {
    const names = ["Figures", "Character Goods", "Trading Cards", "Books & Media", "Toys & Puzzles"];
    expect(namesOf(names.map((name, i) => category(name, name, i)))).toEqual(["Toys & Puzzles"]);
  });

  it("keeps the shop's category order, not the order of the list", () => {
    expect(namesOf([category("mugs", "Mugs", 3), category("kits", "Model Kits", 1), category("bags", "Bags", 2)])).toEqual([
      "Model Kits",
      "Bags",
      "Mugs",
    ]);
  });

  it("gives a subcategory none, also when its parent is not in the list", () => {
    expect(namesOf([category("kits", "Model Kits"), category("tools", "Tools", 0, "kits"), category("old", "Old", 0, "hidden")])).toEqual([
      "Model Kits",
    ]);
  });

  it("gives one tab to two categories that share an address, and none to a name that makes no address", () => {
    const tabs = categoryTabs(
      buildTree([category("one", "Model Kits", 1), category("two", "Model-Kits", 2), category("jp", "グッズ", 3)]),
      new Map([
        ["one", 1],
        ["two", 1],
        ["jp", 1],
      ]),
    );
    expect(tabs?.map((tab) => tab.id)).toEqual(["one"]);
  });

  it("has no answer until the counts arrive, and no tabs for a shop without categories", () => {
    expect(categoryTabs(buildTree([]), null)).toBeNull();
    expect(categoryTabs(buildTree([]), new Map())).toEqual([]);
  });
});

describe("tabPathOfCategory", () => {
  const tree = buildTree([
    category("kits", "Model Kits", 1),
    category("tools", "Tools", 0, "kits"),
    category("paint", "Paint", 0, "tools"),
    category("mugs", "Mugs", 2),
    category("fig", "Figures", 3),
    category("scale", "Scale Figures", 0, "fig"),
    category("goods", "Character Goods", 4),
    category("badges", "Badges", 0, "goods"),
    category("lost", "Plush", 5, "hidden"),
  ]);
  const tabs = categoryTabs(tree, new Map([["kits", 1]]))!;

  it("finds the open category's tab, also from a subcategory at any depth", () => {
    expect(tabPathOfCategory(tabs, tree, "kits")).toBe("/category/model-kits");
    expect(tabPathOfCategory(tabs, tree, "paint")).toBe("/category/model-kits");
  });

  it("finds the section's tab when a section stands for the top-level category", () => {
    expect(tabPathOfCategory(tabs, tree, "fig")).toBe("/figures");
    expect(tabPathOfCategory(tabs, tree, "scale")).toBe("/figures");
    expect(tabPathOfCategory(tabs, tree, "badges")).toBe("/goods");
  });

  it("finds none when no category is open, or the open one has no tab", () => {
    expect(tabPathOfCategory(tabs, tree, null)).toBeUndefined();
    expect(tabPathOfCategory(tabs, tree, "mugs")).toBeUndefined();
    expect(tabPathOfCategory(tabs, tree, "lost")).toBeUndefined();
  });
});
