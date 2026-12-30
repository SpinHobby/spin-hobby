// Finding and linking glossary terms: the search on /glossary, its A–Z bar, and the address of each term.
import type { GlossaryTerm } from "./glossaryApi";

/** Lower case without accents, so "pokemon" and "Pokémon" compare as the same. Other alphabets are left whole (Japanese が stays が). */
function fold(text: string) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase();
}

/** The term's name in an address, and the id of its entry on the page: "Prize figure" → "prize-figure". */
export function termSlug(term: string) {
  return fold(term)
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

/** The link to one term, for any page: glossaryHref("Prize figure") → "/glossary#prize-figure". */
export function glossaryHref(term: string) {
  return `/glossary#${encodeURIComponent(termSlug(term))}`;
}

/** The slug an address points at ("#prize-figure" → "prize-figure"), or "" when it has none or is malformed. */
export function slugFromHash(hash: string) {
  try {
    return decodeURIComponent(hash.replace(/^#/, ""));
  } catch {
    return "";
  }
}

/** The terms whose name or meaning contains the search text, in the same order. An empty search matches every term. */
export function searchTerms(terms: GlossaryTerm[], query: string) {
  const wanted = fold(query.trim());
  return terms.filter((t) => fold(t.term).includes(wanted) || fold(t.meaning).includes(wanted));
}

export const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/** The first term of each letter that has one. Terms starting with a digit or another alphabet have no letter here. */
export function firstByLetter(terms: GlossaryTerm[]) {
  const first = new Map<string, GlossaryTerm>();
  for (const t of terms) {
    const letter = fold(t.term.trim()).charAt(0).toUpperCase();
    if (LETTERS.includes(letter) && !first.has(letter)) first.set(letter, t);
  }
  return first;
}
