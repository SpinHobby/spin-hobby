// The shop's entries by product type that come from its category list (flag "categoryTabs"): the header's tabs, the home page's "Shop by
// type" links and the footer's shop links. They follow the fixed ones (NAV in data.ts, SECTIONS in landing.ts), so a new product type
// gets its entry without a code change.
import type { CategoryNode, CategoryTree } from "../categoryTree";
import { slugify, type NavKey } from "./data";
import { categoryBySlug, categoryPath, landingFromPath, sectionPath, sectionTwin } from "./landing";

export interface CategoryTab {
  id: string;
  name: string;
  path: string;
}

/** Other names a shop gives a section's kind of item, by their address form (the API's standard-tree.ts has similar groups). */
const SECTION_ALIASES = new Map<string, NavKey>([
  ["character-goods", "Goods"],
  ["merchandise", "Goods"],
  ["merch", "Goods"],
  ["plush", "Plushies"],
  ["plush-toys", "Plushies"],
  ["plushes", "Plushies"],
  ["trading-card-games", "Trading Cards"],
  ["tcg", "Trading Cards"],
]);

/** The address of the section that already stands for this category, by its own name or another name for the same thing. */
function sectionFor(tree: CategoryTree, category: CategoryNode) {
  if (category.parentId) return undefined;
  const alias = SECTION_ALIASES.get(slugify(category.name));
  return sectionTwin(tree, category.id) ?? (alias && sectionPath(alias));
}

/** Whether an address opens this category: not when its name has no letters for an address, or another category's address is the same. */
function opensCategory(tree: CategoryTree, path: string, id: string) {
  const landing = landingFromPath(path);
  return landing?.kind === "category" && categoryBySlug(tree, landing.slug)?.id === id;
}

/**
 * A tab for each top-level category that has something to buy (its subcategories' items included) and no section that stands for it, in
 * the shop's category order. `buyable` is how many such items each category has; null, as the answer is then, while the shop's counts
 * have not arrived.
 */
export function categoryTabs(tree: CategoryTree, buyable: Map<string, number> | null): CategoryTab[] | null {
  if (!buyable) return null;
  return (
    tree.roots
      // the tree also puts a category at the top when its parent is not in the list (hidden); that one is not top level
      .filter((c) => !c.parentId && (buyable.get(c.id) ?? 0) > 0 && !sectionFor(tree, c))
      .map((c) => ({ id: c.id, name: c.name, path: categoryPath(tree, c.id) }))
      .filter((tab) => opensCategory(tree, tab.path, tab.id))
  );
}

/** The address of the tab the open category belongs to: its top-level category's own tab, or the section's that stands for it. */
export function tabPathOfCategory(tabs: CategoryTab[], tree: CategoryTree, categoryId: string | null) {
  const top = categoryId ? tree.roots.find((c) => tree.descendants(c.id).has(categoryId)) : undefined;
  return top && (sectionFor(tree, top) ?? tabs.find((tab) => tab.id === top.id)?.path);
}
