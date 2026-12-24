import { ScrollRow } from "../../components/layout/ScrollRow";
import { track } from "../../lib/analytics";
import type { Product } from "../types";
import { ProductCard, type CardActions } from "./ProductViews";

/**
 * Home block "Added this week": items that can be bought now and were first added to the shop in the last 7 days, newest first; `wide`:
 * the last 14 days, when the week had fewer than four ("Added in the last two weeks"). homeRows.ts reads them and says which show. Each
 * card says "New", never a date (the list does not carry one). Nothing at all without items.
 */
export function Fresh({ a, items, wide }: { a: CardActions; items: Product[]; wide: boolean }) {
  if (!items.length) return null;
  const title = wide ? "Added in the last two weeks" : "Added this week";
  return (
    <section className="sf-fresh" aria-labelledby="fresh-title">
      <div className="sf-section-head">
        <h2 id="fresh-title" className="sh-display">
          {title}
        </h2>
      </div>
      <ScrollRow className="sf-pre-row" label={title}>
        {items.map((x) => (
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
