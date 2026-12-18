/*
 * Admin > Sales: the shapes the server's /admin/sales answers with, and the shop's clock. A sale's start and end are typed in the
 * shop's own time (Calgary), whatever time zone the computer showing the admin is in, and sent to the server as exact times.
 */

export type SaleScope = "all" | "section" | "category" | "series" | "products";
export type SaleState = "scheduled" | "live" | "ended";

/** A sale as GET /admin/sales lists it. */
export interface SaleEvent {
  id: string;
  name: string;
  percentOff: number;
  scope: SaleScope;
  section: string | null;
  categoryId: string | null;
  series: string | null;
  productIds: string[];
  excludePreorders: boolean;
  excludeOwnSale: boolean;
  startsAt: string;
  endsAt: string;
  state: SaleState;
  /** How many storefront products it lowers while live. */
  products: number;
}

/** What a sale is saved (or previewed) with. */
export interface SaleDraft {
  name: string;
  percentOff: number;
  scope: SaleScope;
  section: string | null;
  categoryId: string | null;
  series: string | null;
  productIds: string[];
  excludePreorders: boolean;
  excludeOwnSale: boolean;
  startsAt: string;
  endsAt: string;
}

/** POST /admin/sales/preview: what a sale would lower, and what else the Sale section shows. */
export interface SalePreview {
  total: number;
  buyable: number;
  ownSale: number;
  items: {
    id: string;
    name: string;
    image: string | null;
    status: string;
    priceCents: number;
    salePriceCents: number;
    compareAtCents: number;
  }[];
}

export const SCOPE_LABELS: Record<SaleScope, string> = {
  all: "Every product",
  section: "A menu section",
  category: "A category",
  series: "A series",
  products: "Products I pick",
};

/** The storefront menu's names for the sections a sale can cover. */
export const SECTION_LABELS: Record<string, string> = {
  figures: "Figures",
  plushies: "Plushies",
  cards: "Cards",
  goods: "Goods",
  media: "Media",
};

/** The shop's time zone: Calgary. */
export const SHOP_TIME_ZONE = "America/Edmonton";

const parts = (ms: number) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: SHOP_TIME_ZONE,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return p as Record<"year" | "month" | "day" | "hour" | "minute" | "second", string>;
};

/** How far the shop's clock is ahead of UTC at this moment (negative: Calgary is behind), in ms. */
function shopOffset(ms: number) {
  const p = parts(ms);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}

/** "2026-12-26T00:00" on the shop's clock → the exact time, as ISO. Null for an empty or unreadable value. */
export function shopTimeToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // the offset at the wall time, then again at the moment found (right across a daylight-saving change)
  let ms = wall - shopOffset(wall);
  ms = wall - shopOffset(ms);
  return new Date(ms).toISOString();
}

/** An exact time → "2026-12-26T00:00" on the shop's clock, for a date-and-time field. */
export function isoToShopTime(iso: string): string {
  const p = parts(Date.parse(iso));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** "Dec 26, 12:00 a.m." on the shop's clock. */
export function shopTimeLabel(iso: string) {
  return new Date(iso).toLocaleString("en-CA", {
    timeZone: SHOP_TIME_ZONE,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
