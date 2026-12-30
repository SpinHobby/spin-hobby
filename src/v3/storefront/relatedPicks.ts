import { normalizeStatus } from "../format";
import type { Product } from "../types";
import { slugify } from "./data";

/** "You may also like" shows at most this many products. */
const MOST = 8;
/** Products that share only a line, a maker or a category fill the row up to this many, never further: those are weak ties. */
const FILL_TO = 4;

/** One product list to ask the API for, with the tie its answers have to the product being viewed. */
export interface RelatedSearch {
  tie: "series" | "character" | "line" | "maker" | "category";
  params: Record<string, string>;
}

const text = (value: string | null | undefined) => value?.trim() ?? "";
const same = (a: string | null | undefined, b: string | null | undefined) => !!text(a) && text(a).toLowerCase() === text(b).toLowerCase();
/** The same series, however it is spelled ("Re:Zero", "Re: Zero"): the API's /series/<slug> rule. An all-Japanese name has no slug. */
const sameSeries = (a: string | null, b: string | null) => same(a, b) || (!!slugify(text(a)) && slugify(text(a)) === slugify(text(b)));

/** What to ask for, closest tie first. Nothing is asked for a detail the product does not have, and never the whole shop. */
export function relatedSearches(p: Product): RelatedSearch[] {
  const series = text(p.series);
  const slug = slugify(series);
  const searches: RelatedSearch[] = [];
  if (series) searches.push({ tie: "series", params: slug ? { series: slug } : { q: series } });
  if (text(p.character)) searches.push({ tie: "character", params: { q: text(p.character) } });
  if (text(p.productLine)) searches.push({ tie: "line", params: { q: text(p.productLine) } });
  if (text(p.manufacturer)) searches.push({ tie: "maker", params: { q: text(p.manufacturer) } });
  if (p.categoryId) searches.push({ tie: "category", params: { categoryId: p.categoryId } });
  return searches;
}

/**
 * How close `x` is to the product being viewed, 0 the closest; null when nothing real ties them. Lists carry no line or maker, so for
 * those the search that found `x` is the evidence; series, character and category are checked on the product itself.
 */
function closeness(p: Product, x: Product, tie: RelatedSearch["tie"]): number | null {
  const character = same(p.character, x.character);
  if (sameSeries(p.series, x.series)) return character ? 0 : 1;
  if (character) return 2;
  if (tie === "line") return 3;
  if (tie === "maker") return 4;
  if (tie === "category" && !!p.categoryId && x.categoryId === p.categoryId) return 5;
  return null;
}

/**
 * "You may also like" for `p`: the same series first (its own character before the others), then the same character elsewhere, then the
 * same line, maker and category. Never `p` itself (ids are compared in one case: links carry them in lower case, Square in upper), each
 * product once, and only what can be bought. A short or empty list is right when little is related.
 */
export function relatedPicks(p: Product, found: { tie: RelatedSearch["tie"]; items: Product[] }[]): Product[] {
  const best = new Map<string, { item: Product; rank: number }>();
  for (const { tie, items } of found)
    for (const item of items) {
      const key = item.id.toLowerCase();
      if (key === p.id.toLowerCase() || normalizeStatus(item.status) === "out") continue;
      const rank = closeness(p, item, tie);
      const before = best.get(key);
      if (rank !== null && (!before || rank < before.rank)) best.set(key, { item, rank });
    }
  const ranked = [...best.values()].sort((a, b) => a.rank - b.rank); // equal ranks keep the shop's own order
  const close = ranked.filter((x) => x.rank <= 2).length;
  return ranked.slice(0, Math.min(MOST, Math.max(close, FILL_TO))).map((x) => x.item);
}
