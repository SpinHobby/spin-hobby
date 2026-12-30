import type { Product } from "../../v3/types";
import { productPath } from "../../v3/storefront/data";
import { AskToFind } from "./AskToFind";
import { ProductImage, SmallSeries } from "./ProductCards";
import { shortName } from "./productName";

/** Items across on a computer (shop.scss .sf-sold__list). */
const ROW = 6;

/**
 * "Recently sold": what left the shop lately, greyed, each with "Ask us to find one". It shows the shop really sells, and turns a
 * missed item into a request the shop can answer (Admin > Requests). Nothing shows when nothing has sold.
 */
export function RecentlySold({
  items,
  onOpen,
}: {
  items: Product[];
  /** Opens a product in the page (the shop's own Back memory) instead of loading it anew. */
  onOpen?: (p: Product) => void;
}) {
  if (!items.length) return null;
  // whole rows only (six across on a computer): one item alone on a second row looks like a mistake
  const shown = items.length > ROW ? items.slice(0, Math.floor(items.length / ROW) * ROW) : items;
  return (
    <section className="sf-sold" aria-labelledby="sold-title">
      <div className="sf-section-head">
        <h2 id="sold-title" className="sh-display">
          Recently sold
        </h2>
        <span className="sf-muted sf-sold__hint">Missed one? Ask, and we'll look for another.</span>
      </div>
      <ul className="sf-sold__list">
        {shown.map((p) => (
          <li key={p.id} className="sf-sold__item">
            <a
              href={productPath(p)}
              className="sf-sold__photo"
              aria-label={`${p.name}, sold`}
              onClick={(e) => {
                // a plain click stays in the page, so Back returns to this row; a new tab or window (Ctrl, Cmd, Shift, middle) is the link's own
                if (!onOpen || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                onOpen(p);
              }}
            >
              <ProductImage p={p} label={false} />
              <span className="sf-sold__tag">Sold</span>
            </a>
            <SmallSeries p={p} />
            <span className="sf-sold__name" title={p.name}>
              {shortName(p)}
            </span>
            <AskToFind product={p} />
          </li>
        ))}
      </ul>
    </section>
  );
}
