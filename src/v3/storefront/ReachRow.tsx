import { ScrollRow } from "../../components/layout/ScrollRow";
import { track } from "../../lib/analytics";
import { price, type Currency } from "../format";
import { productPhoto } from "../photo";
import type { Product } from "../types";
import type { CartLine } from "./data";
import { shippingGap } from "./nudges";
import { cartBecomes, useShippingPicks } from "./shippingPicks";

/**
 * On a product page: "Reach free shipping", the in-stock items that take the cart to free shipping (the cart drawer's own picks),
 * each with what the cart would come to. Nothing at all when the cart is empty, already ships free, or no item fits.
 */
export function ReachRow({
  p,
  lines,
  subtotal,
  currency,
  onAdd,
}: {
  p: Product;
  lines: CartLine[];
  subtotal: number;
  currency: Currency;
  onAdd: (x: Product) => void;
}) {
  const remaining = shippingGap(subtotal);
  // nothing is asked of the server for an empty cart or once shipping is already free
  if (lines.length === 0 || remaining <= 0) return null;
  return <ReachPicks p={p} lines={lines} subtotal={subtotal} remaining={remaining} currency={currency} onAdd={onAdd} />;
}

function ReachPicks({
  p,
  lines,
  subtotal,
  remaining,
  currency,
  onAdd,
}: {
  p: Product;
  lines: CartLine[];
  subtotal: number;
  remaining: number;
  currency: Currency;
  onAdd: (x: Product) => void;
}) {
  // the page's own item is not an add-on. When nothing reaches free shipping the list holds cheaper items for the cart drawer, but
  // this row promises free shipping, so only items that reach it stay (none: no row).
  const picks = useShippingPicks(lines, remaining, new Set([p.id])).filter((x) => x.priceCents >= remaining);
  if (!picks.length) return null;
  return (
    <section className="sf-reach" aria-labelledby="reach-title">
      <h2 id="reach-title" className="sh-display">
        Reach free shipping
      </h2>
      <p className="sf-muted sf-reach__sub">Add {price(remaining, currency)} more and shipping is free.</p>
      <ScrollRow className="sf-reach__row" label="Reach free shipping">
        {picks.map((x) => (
          <div key={x.id} className="sf-reach__card">
            <span className={`sh-thumb ${x.images[0] ? "" : "sh-ph sh-ph--sm"}`} style={{ width: 56, height: 56 }}>
              {x.images[0] && <img {...productPhoto(x, x.images[0], 112)} alt="" />}
            </span>
            <span className="sf-reach__name">{x.name}</span>
            <span className="sf-reach__price">{price(x.priceCents, currency)}</span>
            <span className="sf-muted sf-reach__total">Cart becomes {price(cartBecomes(subtotal, x.priceCents), currency)}</span>
            <button
              type="button"
              className="sf-pick__add"
              aria-label={`Add ${x.name} to cart`}
              onClick={() => {
                track("reach_add", x.id);
                onAdd(x);
              }}
            >
              + Add
            </button>
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
