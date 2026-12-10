import { useQuery } from "@tanstack/react-query";
import { ScrollRow } from "../../components/layout/ScrollRow";
import { api } from "../../lib/api";
import { track } from "../../lib/analytics";
import type { ProductPage as ProductList } from "../types";
import { ProductCard, type CardActions } from "./ProductViews";

const SHOWN = 12;
const LEAST = 4;

/**
 * Home block "Under $35": items that can be bought now (priced, with a photo, in stock) under 35 dollars CAD, in the server's default
 * order. The threshold is in CAD whatever currency the shopper looks at, so the heading always says CAD. Nothing at all while it
 * loads, if it fails, or with fewer than four items. No "See all": the shop has no address for a price filter.
 */
export function Under35({ a }: { a: CardActions }) {
  const { data } = useQuery({
    queryKey: ["products", "under35"],
    staleTime: 60_000,
    queryFn: () => api<ProductList>(`/products?${new URLSearchParams({ limit: String(SHOWN), max: "35", buyable: "true" })}`),
  });
  // an older server ignores buyable=true without saying so: keep only what can really be bought now for under 35 dollars
  const items = (data?.items ?? [])
    .filter((x) => (x.status === "in" || x.status === "low") && x.priceCents > 0 && x.priceCents < 3500)
    .slice(0, SHOWN);
  if (items.length < LEAST) return null;
  return (
    <section className="sf-under35" aria-labelledby="under35-title">
      <div className="sf-section-head">
        <h2 id="under35-title" className="sh-display">
          Under $35 CAD
        </h2>
      </div>
      <ScrollRow className="sf-pre-row" label="Under $35 CAD">
        {items.map((x) => (
          // the wrapper only listens for the click
          <div
            key={x.id}
            className="sf-under35__card"
            onClickCapture={(e) => {
              // only opening the product counts, not the heart or Add to cart
              if ((e.target as Element).closest(".sf-card__open")) track("home_click_under35", x.id);
            }}
          >
            <ProductCard p={x} a={a} />
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
