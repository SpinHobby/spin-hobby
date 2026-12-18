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
 * What is wrong, in plain words, when a complete Canadian postal code doesn't belong to the province chosen; undefined when it does
 * (or isn't complete yet).
 */
export function regionMismatch(a: { country: "CA" | "US"; province: string; postalCode: string }): string | undefined {
  const postal = a.postalCode.trim().toUpperCase();
  if (a.country !== "CA" || !POSTAL_RE.CA.test(postal)) return undefined;
  const letter = postal.charAt(0);
  const served = SERVED[letter];
  if (!served) return `No Canadian postal code starts with ${letter}. Check the postal code.`;
  if (served.includes(a.province)) return undefined;
  return `${postal} is in ${served.map((p) => NAME[p]).join(" or ")}, but the province chosen is ${NAME[a.province] ?? a.province}. Change the province, or check the postal code.`;
}
