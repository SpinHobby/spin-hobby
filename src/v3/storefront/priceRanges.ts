import { isOn } from "../../features";

/**
 * Flag "priceEntries": the home page's price entries, each with an address of its own (/?price=30-50). Prices are in CAD, and like the
 * server's filter a range holds its lowest price and stops below its highest, so a $30 item is in "$30 to $50" only. The first starts at
 * one cent: an item without an online price is stored as 0 and belongs to no price range.
 */
export const PRICE_ENTRIES = [
  { slug: "under-30", name: "Under $30", min: 0.01, max: 30 },
  { slug: "30-50", name: "$30 to $50", min: 30, max: 50 },
  { slug: "50-100", name: "$50 to $100", min: 50, max: 100 },
  { slug: "100-up", name: "$100 and up", min: 100, max: null },
] as const;
export type PriceEntry = (typeof PRICE_ENTRIES)[number];

export const pricePath = (entry: PriceEntry) => `/?price=${entry.slug}`;

/** The entry a home page address asks for; null for none or an unknown one. A search in the address wins over a price. */
export function priceOfAddress(params: URLSearchParams): PriceEntry | null {
  if (!isOn("priceEntries") || params.get("q")?.trim()) return null;
  return PRICE_ENTRIES.find((e) => e.slug === params.get("price")) ?? null;
}

/** The entry a price filter stands for; null for "Any" and the sidebar's own ranges. */
export const priceEntryNamed = (name: string): PriceEntry | null => PRICE_ENTRIES.find((e) => e.name === name) ?? null;
