import type { HomeClick } from "../../lib/analytics";

/** How each home page block is found on the page, and the name its clicks count under. The two lists that share a row have no class of
 *  their own, so Storefront.tsx marks them with data-list. */
const BLOCKS: [selector: string, click: HomeClick][] = [
  [".sf-ads", "home_click_banner"],
  [".sf-wall", "home_click_wall"],
  [".sf-preorders", "home_click_preorders"],
  ['[data-list="ranking"]', "home_click_ranking"],
  ['[data-list="arrived"]', "home_click_arrived"],
  [".sf-series", "home_click_series"],
  [".sf-recent", "home_click_recent"],
  [".sf-under35", "home_click_under35"],
  [".sf-fresh", "home_click_fresh"],
  ["#shop", "home_click_grid"],
  [".sf-sold", "home_click_sold"],
];

const opensProduct = (link: HTMLAnchorElement) => link.origin === window.location.origin && link.pathname.startsWith("/product/");

/**
 * What a click on the home page counts as: the block whose link to a product was pressed, or null for anything else (the heart, Add to
 * cart, Show more, a link to a section). The series tiles lead to a series, not a product, so there any tile counts.
 */
export function homeClickOf(target: EventTarget | null): HomeClick | null {
  const link = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!link) return null;
  const click = BLOCKS.find(([selector]) => link.closest(selector))?.[1] ?? null;
  return click === "home_click_series" || opensProduct(link) ? click : null;
}
