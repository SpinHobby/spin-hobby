import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import type { Product, ProductPage } from "../types";
import type { HomeData } from "./data";
import type { LayoutSection, StorefrontLayout } from "./layout";

// The home page's product rows and what is in each. With the flag "priceEntries" on, a product is in one of them only: it stays in the row
// that comes first on the page (homeSections in layout.ts), and the newest items are listed once. Left out of that rule: the product grid
// (the whole shop), the wall that previews it, "Recently viewed" (the shopper's own list) and "Recently sold" (nothing in it can be bought).

/** `ranking` and `arrived` share the "lists" block, in this order. */
type Row = "preorders" | "ranking" | "arrived" | "under35" | "fresh";
type Rows = Record<Row, Product[]>;
const ROWS_OF: Partial<Record<LayoutSection, Row[]>> = {
  preorders: ["preorders"],
  lists: ["ranking", "arrived"],
  under35: ["under35"],
  fresh: ["fresh"],
};

/** The scrolling rows show 12 items at most, and nothing at all with fewer than four. */
const SHOWN = 12;
const LEAST = 4;
/** Asked for when repeats are left out: the 12 shown and the most the other rows can take from them. */
const SPARE = 36;

const rowFor = (row: Row, items: Product[]) => {
  if (row !== "under35" && row !== "fresh") return items;
  return items.length < LEAST ? [] : items.slice(0, SHOWN);
};

function fill(order: LayoutSection[], found: Rows, skip: Row): Rows {
  const rows: Rows = { preorders: [], ranking: [], arrived: [], under35: [], fresh: [] };
  const taken = new Set<string>();
  for (const row of order.flatMap((id) => ROWS_OF[id] ?? [])) {
    if (row === skip) continue;
    rows[row] = rowFor(
      row,
      found[row].filter((p) => !taken.has(p.id)),
    );
    for (const p of rows[row]) taken.add(p.id);
  }
  return rows;
}

/**
 * What each row shows once no product is in two of them. `order`: the blocks on the page, top to bottom. "Added this week" is the list of
 * the newest items; "Just arrived" only stands in for it when it has too few to show.
 */
export function withoutRepeats(order: LayoutSection[], found: Rows): Rows {
  const rows = fill(order, found, "arrived");
  return rows.fresh.length ? rows : fill(order, found, "fresh");
}

/** Where the page's blocks wait while `waiting`: the first that can still change (its place in the layout), -1 for none. */
export const heldFrom = (sections: StorefrontLayout["sections"]) =>
  sections.findIndex((s) => s.visible && (s.id === "lists" || s.id === "under35" || s.id === "fresh"));

const buyable = (extra: Record<string, string>, limit: number) =>
  api<ProductPage>(`/products?${new URLSearchParams({ limit: String(limit), buyable: "true", ...extra })}`).then((r) => r.items ?? []);
const NONE: Product[] = [];

/** The home page's product rows. `on`: the home page is on screen. `sections`: the blocks as the page shows them (homeSections). */
export function useHomeRows(on: boolean, home: HomeData | null, sections: StorefrontLayout["sections"]) {
  const once = isOn("priceEntries");
  const limit = once ? SPARE : SHOWN;
  const order = useMemo(() => sections.filter((s) => s.visible).map((s) => s.id), [sections]);
  const asksUnder35 = on && isOn("under35") && order.includes("under35");
  const asksFresh = on && isOn("freshRow") && order.includes("fresh");
  const under35 = useQuery({
    queryKey: ["products", "under35"],
    staleTime: 60_000,
    enabled: asksUnder35,
    // an older server ignores buyable=true without saying so: keep only what can really be bought now for under 35 dollars
    queryFn: async () =>
      (await buyable({ max: "35" }, limit)).filter(
        (x) => (x.status === "in" || x.status === "low") && x.priceCents > 0 && x.priceCents < 3500,
      ),
  });
  const fresh = useQuery({
    queryKey: ["products", "fresh"],
    staleTime: 60_000,
    enabled: asksFresh,
    queryFn: async () => {
      const week = await buyable({ since: "7", sort: "new" }, limit);
      if (week.length >= LEAST) return { items: week, wide: false };
      return { items: await buyable({ since: "14", sort: "new" }, limit), wide: true };
    },
  });
  const freshPending = asksFresh && fresh.isPending;
  const rows = useMemo(() => {
    const found: Rows = {
      preorders: home?.preorders ?? NONE,
      ranking: home?.ranking ?? NONE,
      arrived: home?.newInStock ?? NONE,
      under35: under35.data ?? NONE,
      fresh: fresh.data?.items ?? NONE,
    };
    if (!once) return { ...found, under35: rowFor("under35", found.under35), fresh: rowFor("fresh", found.fresh) };
    const shown = withoutRepeats(order, found);
    // not yet known whether "Added this week" shows: no "Just arrived" that would have to go again
    return freshPending ? { ...shown, arrived: NONE } : shown;
  }, [once, order, home, under35.data, fresh.data, freshPending]);
  return {
    ...rows,
    /** "Added this week" had too few, so it lists the last two weeks. */
    freshWide: !!fresh.data?.wide,
    /** The rows that decide what the others leave out have not answered yet. */
    waiting: once && ((asksUnder35 && under35.isPending) || freshPending),
  };
}
