import { ScrollRow } from "../../components/layout/ScrollRow";
import type { Product } from "../types";
import { ProductCard, type CardActions } from "./ProductViews";

/**
 * Home block "Under $35": items that can be bought now (priced, with a photo, in stock) under 35 dollars CAD, in the server's default
 * order (homeRows.ts reads them and says which show). The threshold is in CAD whatever currency the shopper looks at, so the heading
 * always says CAD. Nothing at all without items.
 */
export function Under35({ a, items }: { a: CardActions; items: Product[] }) {
  if (!items.length) return null;
  return (
    <section className="sf-under35" aria-labelledby="under35-title">
      <div className="sf-section-head">
        <h2 id="under35-title" className="sh-display">
          Under $35 CAD
        </h2>
      </div>
      <ScrollRow className="sf-pre-row" label="Under $35 CAD">
        {items.map((x) => (
          <div key={x.id} className="sf-under35__card">
            <ProductCard p={x} a={a} />
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
