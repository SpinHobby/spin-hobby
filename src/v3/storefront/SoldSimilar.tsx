import { useQuery } from "@tanstack/react-query";
import { ScrollRow } from "../../components/layout/ScrollRow";
import { api } from "../../lib/api";
import { track } from "../../lib/analytics";
import type { Product, ProductPage as ProductList } from "../types";
import { slugify } from "./data";
import { ProductCard, type CardActions } from "./ProductViews";

const SHOWN = 6;

/**
 * On a sold-out product's page: what is in stock now from the same series, in the order the series page lists them. Nothing at all
 * (no heading, no placeholder) for an item without a series, while it loads, or when the series has nothing in stock.
 */
export function SoldSimilar({ p, a, className = "" }: { p: Product; a: CardActions; className?: string }) {
  // an all-Japanese series name slugs to "", which the server treats as no filter: show nothing rather than unrelated items
  const series = p.series?.trim() || null;
  const seriesSlug = series ? slugify(series) : "";
  const { data } = useQuery({
    queryKey: ["products", "sold-similar", p.id, series],
    enabled: !!seriesSlug,
    staleTime: 60_000,
    queryFn: () =>
      // one more than shown, in case the item itself comes back
      api<ProductList>(
        `/products?${new URLSearchParams({ limit: String(SHOWN + 1), sort: "featured", series: seriesSlug, status: "in,low" })}`,
      ),
  });
  const items = (data?.items ?? []).filter((x) => x.id !== p.id).slice(0, SHOWN);
  if (!series || !seriesSlug || !items.length) return null;
  return (
    <section className={`sf-pp__similar ${className}`} aria-labelledby="sold-similar-title">
      <h2 id="sold-similar-title" className="sh-display">
        In stock now from {series}
      </h2>
      <ScrollRow className="sf-pre-row" label={`In stock now from ${series}`}>
        {items.map((x) => (
          // the wrapper only listens for the click
          <div key={x.id} className="sf-pp__similar-card" onClickCapture={() => track("sold_similar_click", x.id)}>
            <ProductCard p={x} a={a} />
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
