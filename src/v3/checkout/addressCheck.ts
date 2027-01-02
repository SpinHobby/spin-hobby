import { POSTAL_RE, STATES } from "./regions";
import { statesOfZip } from "./zipStates";

/**
 * Does a postal code belong to the province or state chosen? Tax follows the address, so the server refuses an order whose postal
 * code and province disagree (spin-hobby-server, checkout-address.ts); this tells the shopper as they type, before they get there.
 * Canada Post's first letters (US ZIP codes: ./zipStates.ts); X is shared by the Northwest Territories and Nunavut.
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

const stateName = (code: string) => (code === "DC" ? "the District of Columbia" : (STATES.find(([c]) => c === code)?.[1] ?? code));

/** As below, for a US ZIP code. Nothing is said while no state is chosen, or of a ZIP code whose state isn't known. */
function zipMismatch(zip: string, state: string) {
  const states = state ? statesOfZip(zip) : undefined;
  if (!states || states.includes(state)) return undefined;
  return {
    field: "Not in this state",
    message: `${zip.slice(0, 5)} is in ${states.map(stateName).join(" or ")}, but the state chosen is ${stateName(state)}. Change the state, or check the ZIP code.`,
  };
}

/**
 * What is wrong when a complete postal code doesn't belong to the province or state chosen: a short label for the field and a plain
 * sentence for under it. Undefined when it does (or isn't complete yet).
 */
export function regionMismatch(a: {
  country: "CA" | "US";
  province: string;
  postalCode: string;
}): { field: string; message: string } | undefined {
  const typed = a.postalCode.trim().toUpperCase();
  if (!POSTAL_RE[a.country].test(typed)) return undefined;
  if (a.country === "US") return zipMismatch(typed, a.province);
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
