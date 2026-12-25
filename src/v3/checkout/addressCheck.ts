import { POSTAL_RE } from "./regions";

/**
 * Does a Canadian postal code belong to the province chosen? Tax follows the address, so the server refuses an order whose postal
 * code and province disagree (spin-hobby-server, checkout-address.ts); this tells the shopper as they type, before they get there.
 * Canada Post's first letters; X is shared by the Northwest Territories and Nunavut.
 */
const SERVED: Record<string, string[]> = {
  A: ["NL"],
  B: ["NS"],
  C: ["PE"],
  E: ["NB"],
  G: ["QC"],
  H: ["QC"],
  J: ["QC"],
  K: ["ON"],
  L: ["ON"],
  M: ["ON"],
  N: ["ON"],
  P: ["ON"],
  R: ["MB"],
  S: ["SK"],
  T: ["AB"],
  V: ["BC"],
  X: ["NT", "NU"],
  Y: ["YT"],
};

/** Names as they read in a sentence ("is in the Northwest Territories"). */
const NAME: Record<string, string> = {
  AB: "Alberta",
  BC: "British Columbia",
  MB: "Manitoba",
  NB: "New Brunswick",
  NL: "Newfoundland and Labrador",
  NS: "Nova Scotia",
  NT: "the Northwest Territories",
  NU: "Nunavut",
  ON: "Ontario",
  PE: "Prince Edward Island",
  QC: "Quebec",
  SK: "Saskatchewan",
  YT: "Yukon",
};

/**
 * What is wrong when a complete Canadian postal code doesn't belong to the province chosen: a short label for the field and a plain
 * sentence for under it. Undefined when it does (or isn't complete yet).
 */
export function regionMismatch(a: {
  country: "CA" | "US";
  province: string;
  postalCode: string;
}): { field: string; message: string } | undefined {
  const typed = a.postalCode.trim().toUpperCase();
  if (a.country !== "CA" || !POSTAL_RE.CA.test(typed)) return undefined;
  const bare = typed.replace(/[\s-]+/g, "");
  const postal = `${bare.slice(0, 3)} ${bare.slice(-3)}`; // as Canada Post writes it, however it was typed
  const letter = bare.charAt(0);
  const served = SERVED[letter];
  if (!served) return { field: "Not a Canadian code", message: `No Canadian postal code starts with ${letter}. Check the postal code.` };
  if (served.includes(a.province)) return undefined;
  return {
    field: "Not in this province",
    message: `${postal} is in ${served.map((p) => NAME[p]).join(" or ")}, but the province chosen is ${NAME[a.province] ?? a.province}. Change the province, or check the postal code.`,
  };
}

/** The id RegionNote (CheckoutTruth.tsx) takes for an address form, for the postal code's aria-describedby. */
export const regionNoteId = (prefix: string) => `${prefix}-region-note`;
