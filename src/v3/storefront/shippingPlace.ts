import { regionMismatch } from "../checkout/addressCheck";
import { POSTAL_RE, PROVINCES, STATES } from "../checkout/regions";

/** Where a shipping estimate is for, as the shopper left the form (ShippingEstimateForm.tsx). */
export interface ShippingPlace {
  country: "CA" | "US";
  /** Chosen by the shopper: a US state, or the territory when a Canadian postal code is shared by two. Empty until chosen. */
  province: string;
  postalCode: string;
}
export const NO_PLACE: ShippingPlace = { country: "CA", province: "", postalCode: "" };

/** The provinces a complete Canadian postal code can be in: one, two for the territories that share a letter, or none. */
const servedBy = (postalCode: string) =>
  POSTAL_RE.CA.test(postalCode.trim())
    ? PROVINCES.filter(([province]) => !regionMismatch({ country: "CA", province, postalCode }))
    : [];

/** The states or territories the shopper has to choose from; none when the postal code already says the province. */
export function regionChoices({ country, postalCode }: ShippingPlace): [string, string][] {
  if (country === "US") return STATES;
  const served = servedBy(postalCode);
  return served.length > 1 ? served : [];
}

/** The province or state to price for, or "" while it isn't known. */
export function provinceOf({ country, province, postalCode }: ShippingPlace): string {
  if (country === "US") return province;
  const served = servedBy(postalCode).map(([code]) => code);
  return served.length === 1 ? served[0] : served.includes(province) ? province : "";
}

/** What still has to be filled in or fixed before a price can be asked for, and on which field; null when nothing. */
export function placeProblem(place: ShippingPlace): { field: "postalCode" | "province"; message: string } | null {
  const { country } = place;
  const postalCode = place.postalCode.trim();
  if (!POSTAL_RE[country].test(postalCode))
    return { field: "postalCode", message: country === "CA" ? "Enter a full code, like A1A 1A1" : "Enter a ZIP code, like 12345" };
  if (country === "CA" && !servedBy(postalCode).length)
    return { field: "postalCode", message: `No Canadian code starts with ${postalCode.charAt(0).toUpperCase()}` };
  return provinceOf(place) ? null : { field: "province", message: "Choose one" };
}

/** The body of POST /cart/quote for these items and place, the way checkout asks before a courier is picked. */
export function estimateRequest(items: { variationId: string; quantity: number }[], place: ShippingPlace) {
  return {
    items: items.map(({ variationId, quantity }) => ({ variationId, quantity })),
    shippingMethod: "standard",
    country: place.country,
    province: provinceOf(place),
    postalCode: place.postalCode.trim(),
  };
}
