import type { Product } from "../types";

/** A product's own packed size (grams, cm), for courier rates: a part that is null comes from its category, else the shop's default. */
export type PackedSize = Pick<Product, "parcelWeightG" | "parcelLengthCm" | "parcelWidthCm" | "parcelHeightCm">;
/** The same as typed in the product drawer. */
export type PackedSizeForm = Record<keyof PackedSize, string>;

/** The most the server takes for one part. */
const MAX_PART = 100_000;

/** The drawer's fields for a product, or null when the server is older than them (saving blanks there would clear a size it kept to itself). */
export function packedSizeForm(p: PackedSize): PackedSizeForm | null {
  if (p.parcelWeightG === undefined) return null;
  const text = (n: number | null | undefined) => (n ? String(n) : "");
  return {
    parcelWeightG: text(p.parcelWeightG),
    parcelLengthCm: text(p.parcelLengthCm),
    parcelWidthCm: text(p.parcelWidthCm),
    parcelHeightCm: text(p.parcelHeightCm),
  };
}

/** Whether a typed part is one the server takes: a whole number in range, or blank. */
export function isPartOk(typed: string) {
  const n = Number(typed);
  return !typed.trim() || (Number.isInteger(n) && n >= 1 && n <= MAX_PART);
}

/** What was typed as numbers (blank: null), or null when a part is not a whole number the server takes. */
export function readPackedSize(form: PackedSizeForm): PackedSize | null {
  if (!Object.values(form).every(isPartOk)) return null;
  return Object.fromEntries(Object.entries(form).map(([key, typed]) => [key, typed.trim() ? Number(typed) : null]));
}

/** The size as PATCH /admin/products/:id takes it. */
export const packedSizeColumns = (size: PackedSize) => ({
  parcel_weight_g: size.parcelWeightG,
  parcel_length_cm: size.parcelLengthCm,
  parcel_width_cm: size.parcelWidthCm,
  parcel_height_cm: size.parcelHeightCm,
});

export const BLANK_SIZE: PackedSizeForm = { parcelWeightG: "", parcelLengthCm: "", parcelWidthCm: "", parcelHeightCm: "" };
export const isBlankSize = (form: PackedSizeForm) => Object.values(form).every((typed) => !typed.trim());

/** GET /admin/shipping/packed-sizes (spin-hobby-server AdminShippingService). */
export interface PackedSizes {
  total: number;
  /** Where the visible products' sizes come from; the three add up to `total`. */
  counts: { product: number; category: number; shop: number };
  /** The products counted in `counts.shop`, by category. */
  usingDefault: UnsizedProduct[];
  /**
   * The shop categories whose size would cover some of those products (its subcategories' too): `products` is how many. Absent, like the
   * products' optional fields, from an API that can't save many sizes at once yet.
   */
  categories?: UnsizedCategory[];
}
export interface UnsizedProduct {
  id: string;
  name: string;
  category: string | null;
  /** The shop category, or null when `category` is only Square's or there is none. */
  categoryId?: string | null;
  imageUrl?: string | null;
  priceCents?: number;
  productType?: string | null;
  /** The size couriers are told today. */
  size?: { weightG: number; lengthCm: number; widthCm: number; heightCm: number };
}
export interface UnsizedCategory {
  id: string;
  parentId: string | null;
  name: string;
  products: number;
}

/** The products of one category in the list to fill in. A parent category whose products are all in subcategories has none of its own. */
export interface SizeGroup {
  key: string;
  label: string;
  /** The shop category, which can be given a size; null when it is only Square's or there is none. */
  category: UnsizedCategory | null;
  products: UnsizedProduct[];
}

/** The products without a size by category, the category that covers most products first. */
export function groupUnsized(products: UnsizedProduct[], categories: UnsizedCategory[]): SizeGroup[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const path = (c: UnsizedCategory) => {
    const names = [c.name];
    for (
      let at = c.parentId ? byId.get(c.parentId) : undefined;
      at && names.length < 10;
      at = at.parentId ? byId.get(at.parentId) : undefined
    )
      names.unshift(at.name);
    return names.join(" > ");
  };
  const groups = new Map<string, SizeGroup>(categories.map((c) => [c.id, { key: c.id, label: path(c), category: c, products: [] }]));
  for (const p of products) {
    const key = p.categoryId && byId.has(p.categoryId) ? p.categoryId : `square:${p.category ?? ""}`;
    const group = groups.get(key) ?? { key, label: p.category ?? "No category", category: null, products: [] };
    group.products.push(p);
    groups.set(key, group);
  }
  const covers = (g: SizeGroup) => g.category?.products ?? g.products.length;
  return [...groups.values()].sort((a, b) => covers(b) - covers(a) || a.label.localeCompare(b.label));
}
