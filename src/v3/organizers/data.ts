import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { buildTree, type CategoryTree } from "../categoryTree";
import { EVENTS, type EventInfo } from "../events/data";
import { isPastEvent } from "../events/dates";
import { categoryPath } from "../storefront/landing";
import type { Facets, HomeData } from "../storefront/data";
import type { Product, ProductPage } from "../types";

/**
 * What the organizers page shows, all read from the shop itself: the events list, the home page, the category counts and a few small
 * product requests. Every hook returns nothing while its answer is missing or fails, and the page leaves that part out.
 */

export interface BoothPhoto {
  id: string;
  imageUrl: string;
  caption: string | null;
  eventName: string | null;
}

/** What a booth photo shows, for people who cannot see it: the owner's caption, else the event it was taken at. */
export const boothPhotoAlt = (p: BoothPhoto) => p.caption ?? (p.eventName ? `Our booth at ${p.eventName}` : "Our booth");

/** The owner's booth photos (Admin > Events). Any failure counts as "no photos": the section is then not shown. */
export function useBoothPhotos(): BoothPhoto[] {
  const { data } = useQuery({
    queryKey: ["booth-photos"],
    queryFn: async () => {
      try {
        const res = await api<{ photos?: BoothPhoto[] }>("/booth-photos");
        return (res.photos ?? []).filter((p) => !!p.imageUrl);
      } catch {
        return [];
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  return data ?? [];
}

export interface OrgEvent extends EventInfo {
  past: boolean;
  /** Only the first event still to come is "next"; any others are "upcoming". */
  tag?: "next" | "upcoming";
}

export interface YearEvents {
  year: number;
  /** Month (0-11) with the events of that year, in date order. */
  months: { month: number; events: OrgEvent[] }[];
  /** Events still to come in a later year than `year`. */
  later: OrgEvent[];
  /** Events already attended in `year`, and the cities and provinces they were in. */
  done: { events: number; cities: number; provinces: number };
  /** The cities of those events, most visited first. */
  cities: { name: string; count: number }[];
}

const cityName = (city: string) => city.split(",")[0].trim();
const provinceName = (city: string) => (city.includes(",") ? (city.split(",").pop() ?? "").trim() : "");

/**
 * The events of the latest year that has an event already attended. Counted from the list itself: nothing here is typed by hand.
 * Adding an event of a later year never hides this year's record: those events show apart, as still to come.
 */
export function yearEvents(list: EventInfo[] = EVENTS): YearEvents | null {
  const sorted = list
    .filter((e) => Number(e.start.slice(0, 4)) > 0)
    .map((e) => ({ ...e, past: isPastEvent(e) }) as OrgEvent)
    .sort((a, b) => a.start.localeCompare(b.start));
  const pastYears = sorted.filter((e) => e.past).map((e) => Number(e.start.slice(0, 4)));
  if (!pastYears.length) return null;
  const year = Math.max(...pastYears);
  const upcoming = sorted.filter((e) => !e.past);
  upcoming.forEach((e, i) => (e.tag = i === 0 ? "next" : "upcoming"));
  const events = sorted.filter((e) => e.start.startsWith(`${year}-`));
  const months: YearEvents["months"] = [];
  for (const e of events) {
    const month = Number(e.start.slice(5, 7)) - 1;
    const last = months[months.length - 1];
    if (last && last.month === month) last.events.push(e);
    else months.push({ month, events: [e] });
  }
  const done = events.filter((e) => e.past && e.city.trim());
  const counts = new Map<string, number>();
  for (const e of done) counts.set(cityName(e.city), (counts.get(cityName(e.city)) ?? 0) + 1);
  const provinces = new Set(done.map((e) => provinceName(e.city)).filter(Boolean));
  return {
    year,
    months,
    later: upcoming.filter((e) => Number(e.start.slice(0, 4)) > year),
    done: { events: events.filter((e) => e.past).length, cities: counts.size, provinces: provinces.size },
    cities: [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

/** The shop's category tree and sold count, from the category counts every shop page shares. */
function useFacets() {
  const query = useQuery({ queryKey: ["products", "facets"], queryFn: () => api<Facets>("/products/facets"), staleTime: 60_000 });
  const tree = useMemo(() => (query.data?.shopCategories?.length ? buildTree(query.data.shopCategories) : null), [query.data]);
  return { facets: query.data ?? null, tree, pending: query.isPending };
}

export interface RangeTile {
  id: string;
  name: string;
  path: string;
  /** Names of the categories beneath it that have items. */
  subtypes: string[];
  /** How many items in the type are in stock or open to pre-order. */
  total: number;
  /** Up to three of them, each with a photo. */
  items: Product[];
}

const MAX_TILES = 8; // one small request per type: never more than this many at once

/**
 * The top-level categories that have something to buy, in the shop's own order, each with real photos. A type that has nothing in
 * stock or open to pre-order, or no photo, is left out, so the number of tiles is the number of product types shown.
 */
export function useRange(): { tiles: RangeTile[]; loading: boolean; sold: number | null } {
  const { facets, tree, pending } = useFacets();
  const roots = useMemo(() => {
    if (!facets || !tree) return [];
    const totals = new Map(facets.shopCategories.map((c) => [c.id, c.total]));
    return tree.roots
      .filter((r) => (totals.get(r.id) ?? 0) > 0)
      .slice(0, MAX_TILES)
      .map((r) => ({
        id: r.id,
        name: r.name,
        path: categoryPath(tree, r.id),
        subtypes: r.children.filter((c) => (totals.get(c.id) ?? 0) > 0).map((c) => c.name),
      }));
  }, [facets, tree]);
  const answers = useQueries({
    queries: roots.map((r) => ({
      queryKey: ["products", "organizers", "range", r.id],
      queryFn: () => api<ProductPage>(`/products?categoryId=${encodeURIComponent(r.id)}&status=in,low,pre&limit=16&sort=variety`),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });
  const loading = pending || answers.some((a) => a.isPending);
  const tiles: RangeTile[] = [];
  roots.forEach((r, i) => {
    const data = answers[i]?.data;
    const items = (data?.items ?? []).filter((p) => p.images.length > 0).slice(0, 3);
    if (data && data.total > 0 && items.length > 0) tiles.push({ ...r, total: data.total, items });
  });
  const out = facets?.status?.out;
  return { tiles, loading, sold: typeof out === "number" && out > 0 ? out : null };
}

/** The top-level category an item belongs to ("" when its category is not in the tree). */
function rootOf(tree: CategoryTree | null, p: Product): string {
  let at = p.categoryId ? tree?.byId.get(p.categoryId) : undefined;
  for (let guard = 0; at?.parentId && guard < 50; guard++) at = tree?.byId.get(at.parentId) ?? at;
  return at?.id ?? p.category ?? "";
}

/** Takes the items in turn from each product type, so no one type fills the row. */
function spread(items: Product[], tree: CategoryTree | null, count: number): Product[] {
  const lanes = new Map<string, Product[]>();
  for (const p of items) {
    const key = rootOf(tree, p);
    lanes.set(key, [...(lanes.get(key) ?? []), p]);
  }
  const out: Product[] = [];
  const queues = [...lanes.values()];
  while (out.length < count && queues.some((q) => q.length)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && out.length < count) out.push(next);
    }
  }
  return out;
}

/** About a dozen sold pieces with photos, taken in turn from each top-level product type. */
export function useSoldPieces(count = 12): Product[] {
  const { tree } = useFacets();
  const { data } = useQuery({
    queryKey: ["products", "organizers", "sold"],
    queryFn: () => api<ProductPage>("/products?status=out,closed&limit=60&sort=variety"),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return useMemo(
    () =>
      spread(
        (data?.items ?? []).filter((p) => p.images.length > 0),
        tree,
        count,
      ),
    [data, tree, count],
  );
}

/** The home page's numbers and open pre-orders (the same request every shop page shares). */
export function useHomeFacts(): { buyable: number | null; preorders: Product[] } {
  const { tree } = useFacets();
  const { data } = useQuery({ queryKey: ["homepage"], queryFn: () => api<HomeData>("/homepage"), staleTime: 60_000 });
  const preorders = useMemo(() => {
    const month = (p: Product) => p.releaseMonth ?? "9999-99"; // no month yet: last
    const withPhoto = (data?.preorders ?? []).filter((p) => p.images.length > 0).sort((a, b) => month(a).localeCompare(month(b)));
    return spread(withPhoto, tree, 6).sort((a, b) => month(a).localeCompare(month(b)));
  }, [data, tree]);
  return {
    buyable: typeof data?.buyableCount === "number" && data.buyableCount > 0 ? data.buyableCount : null,
    preorders,
  };
}
