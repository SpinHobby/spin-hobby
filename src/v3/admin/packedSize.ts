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

/** What was typed as numbers (blank: null), or null when a part is not a whole number the server takes. */
export function readPackedSize(form: PackedSizeForm): PackedSize | null {
  const parts = Object.entries(form).map(([key, typed]) => [key, typed.trim() ? Number(typed) : null] as const);
  if (parts.some(([, n]) => n !== null && (!Number.isInteger(n) || n < 1 || n > MAX_PART))) return null;
  return Object.fromEntries(parts);
}

/** The size as PATCH /admin/products/:id takes it. */
export const packedSizeColumns = (size: PackedSize) => ({
  parcel_weight_g: size.parcelWeightG,
  parcel_length_cm: size.parcelLengthCm,
  parcel_width_cm: size.parcelWidthCm,
  parcel_height_cm: size.parcelHeightCm,
});
