import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import type {
  Dashboard,
  HeroSlide,
  Homepage,
  Order,
  Product,
  ProductPage,
  Readiness,
  ShopCategory,
  StoreEvent,
  StoreSettings,
} from "../types";

export type Screen =
  | "Dashboard"
  | "Products"
  | "Imports"
  | "Photos"
  | "Descriptions"
  | "Gleamshelf"
  | "Barcodes"
  | "Characters"
  | "Catalog health"
  | "Product lists"
  | "Categories"
  | "Series"
  | "Orders"
  | "Reviews"
  | "Requests"
  | "Search"
  | "Homepage"
  | "Settings"
  | "Audit"
  | "Accounts"
  | "Discounts"
  | "Rewards"
  | "Sales"
  | "Send news"
  | "Avatar";
export const SCREENS: Screen[] = [
  "Dashboard",
  "Products",
  "Imports",
  "Photos",
  "Descriptions",
  "Gleamshelf",
  "Barcodes",
  "Characters",
  "Catalog health",
  "Product lists",
  "Categories",
  "Series",
  "Orders",
  "Reviews",
  "Requests",
  "Search",
  "Homepage",
  "Settings",
];

export const DEFAULT_SETTINGS: StoreSettings = {
  payment_provider: "paypal",
  shipping_standard_cents: 899,
  shipping_express_cents: 1999,
  free_shipping_threshold_cents: 7500,
  low_stock_threshold: 3,
  fx_cad_usd: 0.73,
  handling_days_min: 2,
  handling_days_max: 3,
  maintenance_mode: false,
  maintenance_message: null,
  music_playlist_id: null,
};

export interface AdminData {
  dashboard: Dashboard | null;
  products: Product[];
  /** Orders waiting to ship, newest first, for the Dashboard's card: always with the oldest ones (ordersToShip). */
  orders: Order[];
  /** How many orders wait to ship; null while that is not known (not loaded yet, or the request failed). */
  toShipTotal: number | null;
  slides: HeroSlide[];
  events: StoreEvent[];
  /** The built-in defaults until `settingsLoaded`: fine for reading a threshold, never to be shown or saved as the shop's own. */
  settings: StoreSettings;
  /** Whether `settings` came from the server. */
  settingsLoaded: boolean;
  /** The Bank of Canada rate the shop uses for US dollar estimates; null when it can't be reached (`fx_cad_usd` is used then). */
  liveFx: { cadUsd: number; date: string } | null;
  readiness: Readiness | null;
  categories: ShopCategory[];
  /** What the storefront hero shows when no custom slides exist (from GET /homepage). */
  previewSlides: HeroSlide[];
  /** Closing-soon pre-orders and the biggest discount in the catalog (from GET /homepage). */
  promos: { closingSoon: number; maxDiscountPct: number };
  loading: boolean;
  errors: string[];
}

/**
 * The products the admin needs up front: the featured ones (Homepage screen) and the pre-orders. The whole catalog
 * can hold thousands of items, so the Products screen pages through it on its own instead of downloading it here.
 */
async function adminProductsUpFront() {
  const [featured, preorders] = await Promise.all([
    api<ProductPage>("/admin/products?filter=featured&limit=60"),
    api<ProductPage>("/admin/products?filter=pre&limit=60"),
  ]);
  const byId = new Map<string, Product>();
  for (const p of [...featured.items, ...preorders.items]) byId.set(p.id, p);
  return [...byId.values()];
}

/** The most orders the server sends at once. */
const ORDERS_PAGE = 100;
/** Orders asked for twice when there are more than a page: one placed between the two requests must not push out the oldest. */
const ORDERS_OVERLAP = 10;

/** The orders waiting to ship, newest first, and how many there are. Past a page of them, it is the page with the oldest. */
async function ordersToShip() {
  const ask = (offset: number) =>
    api<{ items: Order[]; total: number }>(`/admin/orders?view=to-ship&limit=${ORDERS_PAGE}${offset ? `&offset=${offset}` : ""}`);
  const first = await ask(0);
  return first.total > ORDERS_PAGE ? ask(first.total - ORDERS_PAGE + ORDERS_OVERLAP) : first;
}

export function useAdminData(enabled: boolean) {
  const [data, setData] = useState<AdminData>({
    dashboard: null,
    products: [],
    orders: [],
    toShipTotal: null,
    slides: [],
    events: [],
    settings: DEFAULT_SETTINGS,
    settingsLoaded: false,
    liveFx: null,
    readiness: null,
    categories: [],
    previewSlides: [],
    promos: { closingSoon: 0, maxDiscountPct: 0 },
    loading: true,
    errors: [],
  });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setData((d) => ({ ...d, loading: true }));
    const jobs = [
      api<Dashboard>("/admin/dashboard"),
      adminProductsUpFront(),
      ordersToShip(),
      api<{ slides: HeroSlide[] }>("/admin/homepage/slides"),
      api<{ events: StoreEvent[] }>("/admin/events"),
      api<{ settings: StoreSettings; liveFx?: { cadUsd: number; date: string } | null }>("/admin/settings"),
      api<{ readiness: Readiness }>("/admin/square/readiness"),
      api<{ categories: ShopCategory[] }>("/admin/categories"),
      api<Homepage>("/homepage"),
    ] as const;
    Promise.allSettled(jobs).then(([dash, products, orders, slides, events, settings, readiness, categories, home]) => {
      if (!active) return;
      const errors = [dash, products, orders, slides, events, settings, readiness, categories, home]
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => (r.reason as Error)?.message ?? "Request failed");
      const val = <T>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
      const shop = val(settings);
      setData((d) => ({
        dashboard: val(dash),
        products: val(products) ?? [],
        orders: val(orders)?.items ?? [],
        toShipTotal: val(orders)?.total ?? null,
        slides: val(slides)?.slides ?? [],
        events: val(events)?.events ?? [],
        // when they can't be read, the ones from before stay
        settings: shop?.settings ?? d.settings,
        settingsLoaded: shop?.settings ? true : d.settingsLoaded,
        liveFx: shop ? (shop.liveFx ?? null) : d.liveFx,
        readiness: val(readiness)?.readiness ?? null,
        categories: val(categories)?.categories ?? [],
        previewSlides: (val(home)?.slides ?? []) as HeroSlide[],
        promos: val(home)?.promos ?? { closingSoon: 0, maxDiscountPct: 0 },
        loading: false,
        errors: Array.from(new Set(errors)),
      }));
    });
    return () => {
      active = false;
    };
  }, [enabled, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, setData, reload };
}

export const ORDER_STATUS: Record<string, { label: string; bg: string; fg: string }> = {
  pending: { label: "PENDING", bg: "var(--surface2)", fg: "var(--text2)" },
  paid: { label: "TO SHIP", bg: "var(--gold)", fg: "#1d2a53" },
  fulfilled: { label: "TO SHIP", bg: "var(--gold)", fg: "#1d2a53" },
  preorder_reserved: { label: "PRE-ORDER", bg: "var(--blue)", fg: "#fff" },
  shipped: { label: "SHIPPED", bg: "var(--teal)", fg: "#fff" },
  refunded: { label: "REFUNDED", bg: "var(--surface2)", fg: "var(--text2)" },
  cancelled: { label: "CANCELLED", bg: "var(--surface2)", fg: "var(--muted)" },
};

export function customerName(o: Order) {
  const a = o.shipping_address ?? o.billing_address;
  const first = a?.firstName ?? a?.name?.first;
  const last = a?.lastName ?? a?.name?.last;
  if (first || last) return `${first ? first[0] + "." : ""} ${last ?? ""}`.trim();
  return o.billing_email.split("@")[0];
}

export function addressLine(o: Order) {
  const a = o.shipping_address;
  if (!a) return "—";
  return [
    a.address1 ?? a.address?.primary,
    a.address2 ?? a.address?.secondary,
    [a.city, a.province].filter(Boolean).join(", "),
    a.postalCode,
    a.country,
  ]
    .filter(Boolean)
    .join(", ");
}
