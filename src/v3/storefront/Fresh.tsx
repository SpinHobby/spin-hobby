import { ScrollRow } from "../../components/layout/ScrollRow";
import { track } from "../../lib/analytics";
import { isOn } from "../../features";
import type { Product } from "../types";
import { sectionPath } from "./landing";
import { ProductCard, type CardActions } from "./ProductViews";
import "./Fresh.scss";

const ALL_NEW = sectionPath("New Arrivals");

/**
 * Home block "Added this week": items that can be bought now and were first added to the shop in the last 7 days, newest first; `wide`:
 * the last 14 days, when the week had fewer than four ("Added in the last two weeks"). homeRows.ts reads them and says which show. Each
 * card says "New", never a date (the list does not carry one). Nothing at all without items.
 *
 * Flag "denseHome": on a computer it is a grid of one or two full rows at the page's cards per row, not a sideways row (Fresh.scss), and it
 * links to all new arrivals, which `onOpen` opens without a page load.
 */
export function Fresh({ a, items, wide, onOpen }: { a: CardActions; items: Product[]; wide: boolean; onOpen: (path: string) => void }) {
  if (!items.length) return null;
  const title = wide ? "Added in the last two weeks" : "Added this week";
  const rows = isOn("denseHome");
  return (
    <section className={`sf-fresh${rows ? " sf-fresh--rows" : ""}`} aria-labelledby="fresh-title">
      <div className="sf-section-head">
        <h2 id="fresh-title" className="sh-display">
          {title}
        </h2>
        {rows && (
          <a
            className="sf-link"
            href={ALL_NEW}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              onOpen(ALL_NEW);
            }}
          >
            See all new arrivals →
          </a>
        )}
      </div>
      <ScrollRow className={`sf-pre-row${rows ? " sf-fresh__track" : ""}`} label={title}>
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
