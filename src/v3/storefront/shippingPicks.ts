import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { normalizeStatus } from "../format";
import type { Product, ProductPage as ProductList } from "../types";
import type { CartLine } from "./data";
import { useAddOns } from "./suggestionData";

const NO_PRODUCTS: Product[] = [];

/**
 * Up to `max` add-ons for a cart. Short of free shipping (`remaining` > 0): in stock, not in the cart already, and priced to just
 * cover what's missing (the cheapest that does first), topped up with the next best; items bought with what's in the cart come first
 * among equals. Free shipping reached: the items bought with these. Pure, all money in cents, so it can be checked without a page.
 */
export function chooseShippingPicks(
  together: Product[],
  pool: Product[],
  inCart: ReadonlySet<string>,
  remaining: number,
  exclude: ReadonlySet<string> = new Set(),
  max = 3,
) {
  if (remaining <= 0) return together.filter((p) => !inCart.has(p.variationId));
  const seen = new Set<string>();
  const ok = [...together, ...pool].filter((p) => {
    if (
      seen.has(p.id) ||
      exclude.has(p.id) ||
      inCart.has(p.variationId) ||
      !["in", "low"].includes(normalizeStatus(p.status)) ||
      !(p.priceCents > 0)
    )
      return false;
    seen.add(p.id);
    return true;
  });
  const covers = ok.filter((p) => p.priceCents >= remaining).sort((x, y) => x.priceCents - y.priceCents);
  const rest = ok.filter((p) => p.priceCents < remaining).sort((x, y) => y.priceCents - x.priceCents);
  return [...covers, ...rest].slice(0, max);
}

/** What the cart's goods come to once this item is in it, in cents. */
export const cartBecomes = (subtotalCents: number, priceCents: number) => subtotalCents + priceCents;

/** The cart's picks (the cart drawer's, and the product page's "Reach free shipping" row). `exclude` hides items by id. */
export function useShippingPicks(lines: CartLine[], remaining: number, exclude?: ReadonlySet<string>) {
  const together = useAddOns(lines.map((l) => l.itemId));
  // the same request as the shop's first list would be a different size, so this has its own saved answer
  const { data: pool = NO_PRODUCTS } = useQuery({
    queryKey: ["products", "shipping-picks"],
    queryFn: async () => (await api<ProductList>(`/products?${new URLSearchParams({ limit: "40", sort: "featured" })}`)).items,
    staleTime: 60_000,
  });
  return chooseShippingPicks(together, pool, new Set(lines.map((l) => l.variationId)), remaining, exclude);
}
