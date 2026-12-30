/** Who a wishlist link opens for: everyone, or people who have signed in. */
export type ShareMode = "view" | "members";

/** Most products one link carries: every id sits in the address, and addresses have a length limit. */
export const MAX_SHARED = 100;

/**
 * The link to a wishlist. It holds the list itself, the products' public ids and nothing else: no name, account, note or date, so
 * whoever opens it learns only which products are in it. It is a copy of the list at that moment; later hearts do not change it.
 */
export function wishlistLink(origin: string, mode: ShareMode, ids: string[]) {
  return `${origin}/wishlist/shared?access=${mode}&ids=${ids.slice(0, MAX_SHARED).map(encodeURIComponent).join(",")}`;
}

/** The product ids in a link's `ids`, each once. */
export function sharedIds(raw: string | null) {
  const ids = (raw ?? "").split(",").map((id) => id.trim());
  return [...new Set(ids.filter(Boolean))].slice(0, MAX_SHARED);
}
