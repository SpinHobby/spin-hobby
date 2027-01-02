import { isOn } from "../../features";
import { ALL, DEFAULT_AVAIL, productIdFromPath, type Filters } from "./data";
import { landingFromPath } from "./landing";
import { priceOfAddress } from "./priceRanges";

/** The address of the shopper's saved items, and whether the query of a home page address asks for them. */
export const WISHLIST_PATH = "/?wishlist=1";
export const isWishlistSearch = (search: string) => new URLSearchParams(search).get("wishlist") === "1";

/**
 * The filters a storefront page starts with. With mixedGrid on, they already follow the address (section, series, search, price), so the
 * first list asked for is the right one and not the whole shop's mixed order. Off: the plain home filters. Also used to ask for that
 * first list while the store settings load (prefetch.ts), so it must give exactly what the page will ask for.
 */
export function startFilters(): Filters {
  const base: Filters = {
    nav: "Home",
    category: ALL,
    categoryId: null,
    avail: DEFAULT_AVAIL,
    price: "Any",
    sort: isOn("mixedGrid") ? "mixed" : "featured",
    query: "",
    series: null,
  };
  if (!isOn("mixedGrid") || typeof window === "undefined" || productIdFromPath(window.location.pathname)) return base;
  const landing = landingFromPath(window.location.pathname);
  if (landing?.kind === "section") return { ...base, nav: landing.nav };
  if (landing?.kind === "series") return { ...base, series: landing.slug };
  if (landing) return base;
  if (isWishlistSearch(window.location.search)) return base;
  const params = new URLSearchParams(window.location.search);
  const query = (params.get("q") ?? "").trim().slice(0, 100);
  return { ...base, query, series: seriesOfSearch(query, params), price: priceOfAddress(params)?.name ?? "Any" };
}

/** flag searchSeries: a search narrowed to one series ("Which series?") carries it as ?series=<slug> next to ?q=. */
export function seriesOfSearch(query: string, params: URLSearchParams): string | null {
  if (!isOn("searchSeries") || !query) return null;
  // read as the /series/<slug> page reads it: running slugify again would strip the end dash of a slug cut at 60 letters
  const slug = (params.get("series") ?? "").trim().toLowerCase().slice(0, 100);
  return slug || null;
}
