import { useSyncExternalStore } from "react";
import { isOn } from "../../features";
import type { BannerAd } from "../../components/shop/adRules";
import type { StorefrontLayout } from "./layout";

// Flag "denseHome": on a computer the home page's banner stands above the category panel and the product column, as wide as the page
// (HomeTop.tsx). Where the panel is a sheet (phones, small tablets) it stays in the column, which is as wide as the page there already.

const COMPUTER = "(min-width: 901px)"; // the width from which the panel is beside the products (storefront.scss)
const watchWidth = (changed: () => void) => {
  const query = window.matchMedia?.(COMPUTER);
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
};

/** Whether the banner goes on top: only as the first block the owner shows, and with slides (`undefined`: not known yet). */
export function useBannerOnTop(sections: StorefrontLayout["sections"], slides: BannerAd[] | undefined): boolean {
  const computer = useSyncExternalStore(watchWidth, () => !!window.matchMedia?.(COMPUTER).matches);
  return isOn("denseHome") && computer && sections.find((s) => s.visible)?.id === "hero" && slides?.length !== 0;
}

const watchTheme = (changed: () => void) => {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-shop-theme"] });
  return () => watch.disconnect();
};
/** Whether the shop is shown in the Clover theme, a preview included (ShopTheme.tsx puts the theme on <html>). */
export const useCloverShown = () => useSyncExternalStore(watchTheme, () => document.documentElement.dataset.shopTheme === "clover");

/** The product column's element. With the flag on, <main> is around the banner too, which carries the home page's h1 (ShopBody).
 *  (Typed as the one it replaces: both take the same props here.) */
export const ShopColumn = (isOn("denseHome") ? "div" : "main") as "main";
