/*
 * Admin > Sales: the shapes the server's /admin/sales answers with, and the shop's clock. A sale's start and end are typed in the
 * shop's own time (Calgary), whatever time zone the computer showing the admin is in, and sent to the server as exact times.
 */
import { formatShopTime, shopDateTime, shopDateTimeToIso } from "../../shopTime.js";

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

/** "2026-12-26T00:00" on the shop's clock → the exact time, as ISO (src/shopTime.js). Null for an empty or unreadable value. */
export const shopTimeToIso = (local: string): string | null => shopDateTimeToIso(local);

/** An exact time → "2026-12-26T00:00" on the shop's clock, for a date-and-time field. */
export const isoToShopTime = (iso: string): string => shopDateTime(iso);

/** "Dec 26, 12:00 a.m." on the shop's clock. */
export function shopTimeLabel(iso: string) {
  return formatShopTime(iso, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
