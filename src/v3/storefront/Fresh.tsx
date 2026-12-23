import { useQuery } from "@tanstack/react-query";
import { ScrollRow } from "../../components/layout/ScrollRow";
import { api } from "../../lib/api";
import { track } from "../../lib/analytics";
import type { ProductPage as ProductList } from "../types";
import { ProductCard, type CardActions } from "./ProductViews";

const SHOWN = 12;
const LEAST = 4;

const ask = (days: number) =>
  api<ProductList>(`/products?${new URLSearchParams({ limit: String(SHOWN), buyable: "true", since: String(days), sort: "new" })}`).then(
    (r) => (r.items ?? []).slice(0, SHOWN),
  );

/**
 * Home block "Added this week": items that can be bought now and were first added to the shop in the last 7 days, newest first. With
 * fewer than four, the last 14 days ("Added in the last two weeks"); with fewer than four again, nothing at all. Each card says "New",
 * never a date (the list does not carry one). Nothing while it loads or if it fails.
 */
export function Fresh({ a }: { a: CardActions }) {
  const { data } = useQuery({
    queryKey: ["products", "fresh"],
    staleTime: 60_000,
    queryFn: async () => {
      const week = await ask(7);
      if (week.length >= LEAST) return { items: week, wide: false };
      return { items: await ask(14), wide: true };
    },
  });
  if (!data || data.items.length < LEAST) return null;
  const title = data.wide ? "Added in the last two weeks" : "Added this week";
  return (
    <section className="sf-fresh" aria-labelledby="fresh-title">
      <div className="sf-section-head">
        <h2 id="fresh-title" className="sh-display">
          {title}
        </h2>
      </div>
      <ScrollRow className="sf-pre-row" label={title}>
        {data.items.map((x) => (
          // the wrapper only listens for the click
          <div
            key={x.id}
            className="sf-fresh__card"
            onClickCapture={(e) => {
              // only opening the product counts, not the heart or Add to cart
              if ((e.target as Element).closest(".sf-card__open")) track("home_click_fresh", x.id);
            }}
          >
            <span className="sf-fresh__new">New</span>
            <ProductCard p={x} a={a} />
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
