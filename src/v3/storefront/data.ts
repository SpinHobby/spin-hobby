import { track } from "../../lib/analytics";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { infiniteQueryOptions, keepPreviousData, queryOptions, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { isOn } from "../../features";
import { errorMessage, queryClient } from "../../lib/query";
import { normalizeStatus } from "../format";
import { frameOf, type PhotoFrame } from "../photo";
import { useLocalState } from "../hooks";
import { clearPlacedOrder } from "../checkout/lastOrder";
import { afterPurchase } from "../checkout/paymentSettled";
import { BUY_NOW_KEY, buyNowOrdered, changeLines, noteBuyNowTaken, noteTakenOut, onLinesChange, savedLines } from "./savedLines";
import { priceEntryNamed, type PriceEntry } from "./priceRanges";
import type { Homepage, Product, ProductPage, ProductStatus, ShopCategory, SortKey } from "../types";

// All filtering, sorting, counting and paging happens on the server (GET /products, /products/facets).
// This file only turns what the shopper clicked into query parameters.

export const NAV = [
  "Home",
  "New Arrivals",
  "Pre-Orders",
  "Figures",
  "Plushies",
  "Trading Cards",
  "Goods",
  "Books & Media",
  "Sale",
] as const;
export type NavKey = (typeof NAV)[number] | "Category";

/** Storefront menu → server section (see GROUPS in the API's catalog service). */
const NAV_GROUP: Partial<Record<NavKey, string>> = {
  "New Arrivals": "new",
  "Pre-Orders": "preorders",
  Sale: "sale",
  Figures: "figures",
  Plushies: "plushies",
  "Trading Cards": "cards",
  Goods: "goods",
  "Books & Media": "media",
};

export const PRICES = [
  { name: "Any", min: null, max: null },
  { name: "Under $25", min: 0, max: 25 },
  { name: "$25–75", min: 25, max: 75 },
  { name: "$75–150", min: 75, max: 150 },
  { name: "$150+", min: 150, max: null },
] as const;
export type PriceName = (typeof PRICES)[number]["name"];

export const AVAIL = [
  { name: "In stock", statuses: ["in", "low"] as ProductStatus[], color: "var(--teal)" },
  { name: "Pre-order", statuses: ["pre"] as ProductStatus[], color: "var(--blue)" },
  { name: "Sold out", statuses: ["out", "closed"] as (ProductStatus | "closed")[], color: "var(--muted)" },
] as const;
export type AvailName = (typeof AVAIL)[number]["name"];

/** "mixed" is the home page's own starting order (shown as "Featured" in the picker); it is only used while the mixedGrid flag is on. */
export type ShopSort = SortKey | "featured" | "mixed";
export const SORTS: { value: ShopSort; label: string }[] = [
  { value: "featured", label: "Featured" },
  { value: "new", label: "Newest" },
  { value: "release", label: "Release date" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "pop", label: "Popularity" },
];

export interface Filters {
  nav: NavKey;
  category: string; // "All categories" or a Square category name (only when the shop has no category tree)
  categoryId: string | null; // shop category; the server includes all of its subcategories
  avail: Record<AvailName, boolean>;
  price: PriceName | PriceEntry["name"];
  sort: ShopSort;
  query: string;
  /** A series by its address form ("re-zero"), from a /series/<slug> page. */
  series: string | null;
}

export const ALL = "All categories";
// Sold-out items are hidden until a shopper ticks "Sold out": most of the catalog is out of stock, and the shop should lead with what can be bought.
export const DEFAULT_AVAIL: Filters["avail"] = { "In stock": true, "Pre-order": true, "Sold out": false };
/** No filter at all, sold-out items included: for a list someone chose by hand (the wishlist, a shared list), which nothing may shorten. */
export const NO_FILTERS: Filters = {
  nav: "Home",
  category: ALL,
  categoryId: null,
  avail: { "In stock": true, "Pre-order": true, "Sold out": true },
  price: "Any",
  sort: "featured",
  query: "",
  series: null,
};
// 30, not 24: the shop page shows more before "Show more" (the owner, 2026-11-24), and 30 fills whole rows at 2, 3, 5 and 6 a row
const PAGE = 30;

/** The plain home page: no search, category, series, price or availability change, not the wishlist. */
export function isPlainHome(f: Filters, wishlistIds: string[] | null = null) {
  return (
    f.nav === "Home" &&
    f.category === ALL &&
    !f.categoryId &&
    !f.query.trim() &&
    !f.series &&
    f.price === "Any" &&
    AVAIL.every((a) => f.avail[a.name] === DEFAULT_AVAIL[a.name]) &&
    !wishlistIds
  );
}

function toQuery(f: Filters, wishlistIds: string[] | null) {
  // the mixed order only where the shopper has chosen nothing; anywhere else it is the usual "featured"
  const sort = f.sort === "mixed" ? (isOn("mixedGrid") && isPlainHome(f, wishlistIds) ? "variety" : "featured") : f.sort;
  const q = new URLSearchParams({ limit: String(PAGE), sort });
  const group = NAV_GROUP[f.nav];
  if (group) q.set("group", group);
  if (f.categoryId) q.set("categoryId", f.categoryId);
  else if (f.category !== ALL) q.set("category", f.category);
  const statuses = AVAIL.filter((a) => f.avail[a.name]).flatMap((a) => a.statuses);
  if (statuses.length < AVAIL.flatMap((a) => a.statuses).length) q.set("status", statuses.length ? statuses.join(",") : "none");
  const price = priceEntryNamed(f.price) ?? PRICES.find((p) => p.name === f.price)!;
  if (price.min !== null) q.set("min", String(price.min));
  if (price.max !== null) q.set("max", String(price.max));
  if (f.query.trim()) q.set("q", f.query.trim());
  if (f.series) q.set("series", f.series);
  if (wishlistIds) q.set("ids", wishlistIds.join(","));
  return q;
}

/** How many items the shop lists at a home page price entry's address: the same question its page asks, for one item. */
export async function countAtPrice(price: PriceEntry["name"]) {
  const q = toQuery(
    { nav: "Home", category: ALL, categoryId: null, avail: DEFAULT_AVAIL, price, sort: "featured", query: "", series: null },
    null,
  );
  q.set("limit", "1");
  return (await api<ProductPage>(`/products?${q}`)).total;
}

export interface Facets {
  total: number;
  categories: { name: string; count: number }[];
  /** `total` counts every item, sold out included; `buyable` those in stock or open for pre-order (an older API doesn't send it). Both
   *  include the subcategories' items. */
  shopCategories: (ShopCategory & { total: number; buyable?: number })[];
  status: { in: number; pre: number; out: number };
}

export type HomeData = Omit<Homepage, "success"> & {
  promos?: { closingSoon: number; maxDiscountPct: number };
  freeShippingThresholdCents?: number;
  /** How many items can be bought now, counted by the server; only sent when the server's HOME_COUNTS is on. */
  buyableCount?: number;
};

// Each read below is defined once, for its hook and for prefetchStorefront, so a read started early is the very one the page uses.
const homeQuery = queryOptions({ queryKey: ["homepage"], queryFn: () => api<HomeData>("/homepage"), staleTime: 60_000 });
const facetsQuery = queryOptions({ queryKey: ["products", "facets"], queryFn: () => api<Facets>("/products/facets"), staleTime: 60_000 });
const productsKey = (query: string) => ["products", "list", query] as const;
const productListQuery = (query: string) =>
  infiniteQueryOptions({
    queryKey: productsKey(query),
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams(query);
      if (pageParam) q.set("cursor", pageParam);
      return api<ProductPage>(`/products?${q}`);
    },
    initialPageParam: "",
    getNextPageParam: (last) => (last.items.length ? last.cursor : undefined),
    // Coming back to the tab refreshes a list of one page only: after "Show more" it would ask for every loaded page again, one after
    // another. Stock is checked again on the product page and in the checkout quote.
    refetchOnWindowFocus: (query) => (query.state.data?.pages.length ?? 0) <= 1,
  });

/** Product ids whose page was asked for by prefetchStorefront, before the page itself was drawn, until that page is left. */
const prefetchedProducts = new Set<string>();
// The prefetched answer is only for the page it was asked for: once that page has gone (the product page stops showing it), opening the
// product again asks again, however soon, as for any product.
queryClient.getQueryCache().subscribe((e) => {
  if (e.type === "observerRemoved" && e.query.queryKey[0] === "product") prefetchedProducts.delete(String(e.query.queryKey[1]));
});
/** One product with its description, JAN code and fresh stock (the product page). */
export const productQuery = (id: string) =>
  queryOptions({
    queryKey: ["product", id.toLowerCase()],
    queryFn: async () => {
      const load = (key: string) => api<{ item: Product }>(`/square/catalog/${encodeURIComponent(key)}`);
      // links carry the id in lower case (the API finds it in any case); an older API needs Square's upper case, and answers "not found"
      const res = await load(id).catch((e: { status?: number }) =>
        e.status === 404 && id !== id.toUpperCase() ? load(id.toUpperCase()) : Promise.reject(e),
      );
      return res.item;
    },
    // Stock and price must be current, so a product opened before is asked for again each time (0). The one exception is the answer
    // asked for while the page was loading (prefetchStorefront): it is seconds old when the page draws, so it is not asked for twice.
    // It is that page's alone: leaving the page ends it (above), so coming back within the 10 seconds asks again.
    staleTime: (q) => (q.state.dataUpdateCount === 1 && prefetchedProducts.has(id.toLowerCase()) ? 10_000 : 0),
  });

/**
 * Starts the reads the first storefront page needs (the home sections, the sidebar counts, the first list of products and, on a product
 * page, the product) straight away, together with the store settings, instead of after them: nothing is drawn until the settings answer
 * (App.tsx), and only then did the page ask for its own data, one round trip later. The page then finds them under the same keys.
 */
export function prefetchStorefront(pathname: string, search: string, filters: Filters) {
  void queryClient.prefetchQuery(homeQuery);
  void queryClient.prefetchQuery(facetsQuery);
  const id = productIdFromPath(pathname);
  // the list only where the page keeps its first filters: a section, category, series or search page changes them once it has drawn.
  // A home visit from a tagged ad or email link (?utm_source=, ?gclid= ...) is still the plain home page, so it is prefetched too.
  if ((pathname === "/" && onlyTracking(search)) || id)
    void queryClient.prefetchInfiniteQuery(productListQuery(toQuery(filters, null).toString()));
  if (id) {
    prefetchedProducts.add(id.toLowerCase());
    void queryClient.prefetchQuery(productQuery(id));
  }
}

/** Parameters a link carries for attribution only: the page draws the same with or without them. */
const TRACKING = /^(utm_[a-z]+|gclid|gbraid|wbraid|fbclid|msclkid|ttclid|twclid|li_fat_id|mc_cid|mc_eid|_ga|_gl|igshid|srsltid)$/i;

/** True when an address's query is empty or holds nothing but tracking parameters. */
export function onlyTracking(search: string): boolean {
  for (const key of new URLSearchParams(search).keys()) if (!TRACKING.test(key)) return false;
  return true;
}

/** Homepage sections + sidebar counts: shared by every page that asks, and refreshed when a shopper comes back to them. */
export function useStorefront() {
  const home = useQuery(homeQuery);
  const facets = useQuery(facetsQuery);
  // the page is drawn from both together, so neither is handed over until both have arrived
  const ready = !!home.data && !!facets.data;
  const { refetch: reloadHome } = home;
  const { refetch: reloadFacets } = facets;
  const reload = useCallback(() => {
    void reloadHome();
    void reloadFacets();
  }, [reloadHome, reloadFacets]);
  // a reload in progress shows no error, as before
  const error = home.isFetching || facets.isFetching ? null : errorMessage(home.error ?? facets.error);
  return { home: ready ? home.data : null, facets: ready ? facets.data : null, error, reload };
}

/** One page of products for the current filters, with "load more". Re-queries when filters change. */
export function useProducts(filters: Filters, wishlistIds: string[] | null) {
  const query = useMemo(() => toQuery(filters, wishlistIds).toString(), [filters, wishlistIds]);
  const client = useQueryClient();
  // Small debounce so typing in search or toggling filters doesn't fire a request per keystroke. A list already seen
  // (Back from a product, a filter switched off again) needs no request, so it shows at once.
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(query), 150);
    return () => window.clearTimeout(timer);
  }, [query]);
  const seen = client.getQueryData(productsKey(query)) !== undefined;
  const active = seen ? query : settled;

  const list = useInfiniteQuery({
    ...productListQuery(active),
    // the previous list stays on screen (dimmed by `loading`) until the new one arrives
    placeholderData: keepPreviousData,
  });

  // what was last shown, kept when a read fails so the page doesn't empty under the error
  const shown = useRef(list.data);
  if (list.data) shown.current = list.data;
  const pages = (list.data ?? shown.current)?.pages;
  const first = pages?.[0];
  const { fetchNextPage, refetch, hasNextPage, isFetchingNextPage } = list;

  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const retry = useCallback(() => void refetch(), [refetch]);

  // the pages on screen answer these very filters (not the ones kept from before them), so a later request that fails takes none away:
  // a failed next page is told beside "Show more", and a failed quiet refresh not at all
  const own = !!list.data && !list.isPlaceholderData;
  // waiting for the debounce, the first answer, the answer to new filters, or a retry
  const loading = active !== query || list.isPending || list.isPlaceholderData || (!own && list.isError && list.isFetching);
  return {
    items: useMemo(() => pages?.flatMap((page) => page.items) ?? [], [pages]),
    total: first?.total ?? 0,
    cursor: hasNextPage ? pages?.at(-1)?.cursor : undefined,
    didYouMean: first?.didYouMean,
    closeMatches: first?.closeMatches,
    understood: first?.understood,
    seriesMatches: first?.seriesMatches,
    seriesNames: first?.seriesNames,
    loading,
    loadingMore: isFetchingNextPage,
    error: loading || own ? null : errorMessage(list.error),
    /** The next page could not be loaded; `loadMore` asks for it again. */
    moreError: !loading && own && list.isFetchNextPageError && !isFetchingNextPage ? errorMessage(list.error) : null,
    loadMore,
    retry,
  };
}

/**
 * For a list that came back empty with sold-out items hidden: how many pieces the same question finds among the sold ones, so the page can
 * say they have sold. Asked only while `enabled`. Close spellings are not counted: a mistyped search needs its spelling help instead.
 */
export function useSoldCount(filters: Filters, enabled: boolean) {
  const query = useMemo(() => {
    const q = toQuery({ ...filters, avail: { "In stock": false, "Pre-order": false, "Sold out": true } }, null);
    q.set("limit", "1");
    return q.toString();
  }, [filters]);
  const sold = useQuery({ queryKey: ["products", "sold-count", query], queryFn: () => api<ProductPage>(`/products?${query}`), enabled });
  return { count: enabled && sold.data && !sold.data.closeMatches ? sold.data.total : 0, loading: enabled && sold.isPending };
}

// ---------------------------------------------------------------- cart
export interface CartLine {
  variationId: string;
  itemId: string;
  name: string;
  imageUrl: string | null;
  /** The photo is a transparent cut-out (shown on the shop background). */
  imageCutout?: boolean;
  /** Where the photo sits in its square, if an admin moved or zoomed it. */
  imageFrame?: PhotoFrame;
  unitPriceCents: number;
  quantity: number;
  isPreorder: boolean;
  maxPerCustomer: number | null;
  /** The most of this item the cart may hold: the per-customer limit or the stock seen when it was added (see purchaseCap). Lines saved
   *  before this field existed have none, and fall back to the per-customer limit. The server's price check stays the final word. */
  cap?: number;
}

/** The most a cart line's quantity may be raised to. */
export const lineCap = (l: CartLine): number => l.cap ?? l.maxPerCustomer ?? 99;

// ---------------------------------------------------------------- product pages
/** /product/<id>/<name-slug>. Only the id matters; the slug is for people reading the link. */
/** Lower-case words joined by dashes, accents dropped, for addresses ("Re:Zero" → "re-zero", "Pokémon" → "pokemon"). Keep in sync with
 * scripts/generate-seo.mjs and the API's slugify (src/modules/catalog/slug.ts), which matches /series/<slug> the same way. */
export function slugify(text: string) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function productPath(p: Pick<Product, "id" | "name">) {
  const slug = slugify(p.name);
  // lower case: Netlify serves the pre-built product pages from lower-case paths (it redirects any other), and the API finds an id in any case
  return `/product/${encodeURIComponent(p.id.toLowerCase())}${slug ? `/${slug}` : ""}`;
}
export function productIdFromPath(pathname: string): string | null {
  const m = /^\/product\/([^/]+)/.exec(pathname);
  return m ? decodeURIComponent(m[1]) : null;
}

/** Most you can put in the cart in one go: the per-customer limit, else stock (in-stock items), else 99. */
export function purchaseCap(p: Product) {
  const stockCap = p.stockCount && normalizeStatus(p.status) !== "pre" ? p.stockCount : 99;
  return Math.max(1, Math.min(p.maxPerCustomer ?? 99, stockCap));
}

function cartLine(p: Product, qty: number): CartLine {
  return {
    variationId: p.variationId,
    itemId: p.id,
    name: p.name,
    imageUrl: p.images[0] ?? null,
    imageCutout: !!p.images[0] && !!p.cutouts?.includes(p.images[0]),
    imageFrame: frameOf(p, p.images[0]),
    unitPriceCents: p.priceCents,
    quantity: Math.min(qty, purchaseCap(p)),
    isPreorder: p.status === "pre",
    maxPerCustomer: p.maxPerCustomer,
    cap: purchaseCap(p),
  };
}

const CART_KEY = "spinhobby-cart-v3";
export const BUY_NOW_PATH = "/checkout/now";

/**
 * Starts "Buy now" in this tab: checkout for just this item (and quantity), leaving the cart and other tabs as they are. Saved
 * straight away, before the caller goes to BUY_NOW_PATH, so checkout reads it on arrival.
 */
export function startBuyNow(p: Product, qty = 1) {
  track("add_to_cart", p.id); // the funnel's "added to cart" step, or checkouts would outnumber it
  clearPlacedOrder(); // a new purchase: the error screen stops talking about the last order (src/v3/checkout/lastOrder.ts)
  changeLines(BUY_NOW_KEY, () => [cartLine(p, qty)]);
}

/** The cart, kept in this browser and the same in all its tabs (./savedLines.ts). */
export function useCart() {
  return useLines(CART_KEY);
}
/** This tab's one item from "Buy now", with the same controls as the cart (checkout uses either). `ordered`: an order took it. */
export function useBuyNow() {
  const item = useLines(BUY_NOW_KEY);
  return { ...item, ordered: buyNowOrdered() };
}

function useLines(key: string) {
  const lines = useSyncExternalStore(onLinesChange, () => savedLines(key));
  const add = useCallback(
    (p: Product, qty = 1) => {
      track("add_to_cart", p.id);
      clearPlacedOrder(); // a new purchase: the error screen stops talking about the last order
      changeLines(key, (current) => {
        const existing = current.find((l) => l.variationId === p.variationId);
        if (existing) {
          const cap = purchaseCap(p);
          return current.map((l) => (l.variationId === p.variationId ? { ...l, quantity: Math.min(l.quantity + qty, cap), cap } : l));
        }
        return [...current, cartLine(p, qty)];
      });
    },
    [key],
  );
  const setQty = useCallback(
    (variationId: string, quantity: number) => {
      changeLines(key, (current) =>
        quantity <= 0
          ? current.filter((l) => l.variationId !== variationId)
          : current.map((l) => (l.variationId === variationId ? { ...l, quantity: Math.min(quantity, lineCap(l)) } : l)),
      );
    },
    [key],
  );
  /** Takes out what an order bought, also for a page that has since closed, and notes it for the other tabs. Returns what is left. */
  const take = useCallback(
    (orderId: number, bought: { variationId: string; quantity: number }[]) => {
      noteTakenOut(orderId);
      if (key === BUY_NOW_KEY) noteBuyNowTaken(orderId, bought);
      else changeLines(key, (current) => afterPurchase(current, bought).filter((l) => l.quantity > 0));
      return savedLines(key);
    },
    [key],
  );
  const count = useMemo(() => lines.reduce((s, l) => s + l.quantity, 0), [lines]);
  const subtotal = useMemo(() => lines.reduce((s, l) => s + l.quantity * l.unitPriceCents, 0), [lines]);
  const has = useCallback((variationId: string) => lines.some((l) => l.variationId === variationId), [lines]);
  const qtyOf = useCallback((variationId: string) => lines.find((l) => l.variationId === variationId)?.quantity ?? 0, [lines]);
  return { lines, add, setQty, take, count, subtotal, has, qtyOf };
}

// ---------------------------------------------------------------- wishlist
/** Local wishlist for guests; mirrored to /wishlist when signed in. */
/** Hearts saved by a guest, in this browser. (The name is kept so guests' existing hearts carry over.) */
const GUEST_WISHLIST_KEY = "spinhobby-wishlist-v3";

/**
 * The shopper's wishlist (the ♡ on products).
 *
 * - **Guests**: kept in this browser, since there is no account to save it to.
 * - **Signed in**: the account's list on the server is the one truth. A heart shows at once and the server is told; if the
 *   server refuses, the heart goes back and the shopper is told why.
 * - **Signing in** moves the guest's hearts into the account, then forgets the browser copy, so they show on every device. A heart the
 *   account could not take yet (the server busy or out of reach) stays in the browser and is added on the next visit.
 * - **Signing out** clears what's shown and the browser copy, so the next person on a shared computer doesn't see them (the
 *   account keeps them for next time).
 */
export function useWishlist(userId: string | null, onError: (message: string) => void) {
  const [guest, setGuest] = useLocalState<string[]>(GUEST_WISHLIST_KEY, []);
  // signed in: the full saved products (newest first, with `addedAt`), not just ids, so the account page's Wishlist tab
  // can show a card for each one without a second request
  const [account, setAccount] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // the account whose list has arrived (so a count that jumps from 0 to the saved number is not mistaken for a press)
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const guestNow = useRef(guest);
  guestNow.current = guest;
  const previousUser = useRef<string | null>(userId);

  const load = useCallback(() => {
    if (!userId) return () => {};
    let live = true;
    setLoading(true);
    setError(null);
    (async () => {
      const saved = (await api<{ items: Product[] }>("/wishlist")).items;
      // hearts made before signing in that the account doesn't have yet (a product that's gone is skipped)
      const toMove = guestNow.current.filter((id) => !saved.some((p) => p.id === id));
      if (!toMove.length) return { items: saved, left: [] };
      const notYet: string[] = [];
      // a few at a time: a long list sent all at once can itself be refused as too many requests
      for (let i = 0; i < toMove.length; i += 4)
        await Promise.all(
          toMove.slice(i, i + 4).map((id) =>
            api("/wishlist", { method: "POST", body: JSON.stringify({ squareItemId: id }) }).catch((e: { status?: number }) => {
              // 400 is the server's "not available" for a product that is gone; anything else may work next time
              if (e.status !== 400 && e.status !== 404) notYet.push(id);
            }),
          ),
        );
      const items = (await api<{ items: Product[] }>("/wishlist")).items;
      return { items, left: notYet.filter((id) => !items.some((p) => p.id === id)) };
    })()
      .then(({ items, left }) => {
        if (!live) return;
        setAccount(items);
        setGuest(left);
        setLoadedFor(userId);
        if (left.length) onError("Some saved items couldn't be added to your account yet. We'll try again next time you visit.");
      })
      .catch((e: Error) => {
        if (!live) return;
        setError(errorMessage(e));
        setLoadedFor(userId);
        onError("Your wishlist couldn't be loaded. Try again in a moment.");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the account changes; the guest list is read at that moment
  }, [userId]);

  useEffect(() => {
    const before = previousUser.current;
    previousUser.current = userId;
    setLoadedFor(null);
    if (!userId) {
      setAccount([]);
      setError(null);
      if (before) setGuest([]); // just signed out
      return;
    }
    return load();
  }, [userId, load, setGuest]);

  const ids = useMemo(() => (userId ? account.map((p) => p.id) : guest), [userId, account, guest]);
  const toggle = useCallback(
    (p: Product) => {
      const on = ids.includes(p.id);
      if (!userId) {
        setGuest((list) => (on ? list.filter((id) => id !== p.id) : [p.id, ...list]));
        return;
      }
      // one still waiting in the browser to be added (see load) no longer waits once this press has settled it
      const settle = () => setGuest((list) => (list.includes(p.id) ? list.filter((id) => id !== p.id) : list));
      if (on) settle();
      setAccount((list) => (on ? list.filter((i) => i.id !== p.id) : [{ ...p, addedAt: new Date().toISOString() }, ...list]));
      const request = on
        ? api(`/wishlist/${encodeURIComponent(p.id)}`, { method: "DELETE" })
        : api("/wishlist", { method: "POST", body: JSON.stringify({ squareItemId: p.id }) });
      request.then(settle).catch((e: Error) => {
        // the server said no: show the heart as it really is
        setAccount((list) =>
          on ? [{ ...p, addedAt: new Date().toISOString() }, ...list.filter((i) => i.id !== p.id)] : list.filter((i) => i.id !== p.id),
        );
        onError(e.message);
      });
    },
    [ids, userId, setGuest, onError],
  );

  const set = useMemo(() => new Set(ids), [ids]);
  return {
    ids: set,
    list: ids,
    count: ids.length,
    items: userId ? account : [],
    loaded: !userId || loadedFor === userId,
    loading: !!userId && loading,
    error,
    retry: load,
    toggle,
  };
}
