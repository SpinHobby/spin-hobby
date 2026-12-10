import { useRef } from "react";
import { price, normalizeStatus, type Currency } from "../format";
import type { Product } from "../types";
import { ProductImage, ProductLink, type CardActions } from "./ProductViews";
import { noPrice } from "../../components/shop/priceOnRequest";

const SHOWN = 24;
const LEAST = 6;

/** What a shopper can buy now: not sold out, has a price (the same test the cards use for their buy button), and has a photo. */
const buyable = (p: Product) => normalizeStatus(p.status) !== "out" && !noPrice(p) && !!p.images[0];

/** Moves to the big grid below and puts the keyboard (and a screen reader) there. */
function seeAll() {
  const grid = document.getElementById("shop");
  const title = document.getElementById("shop-title");
  if (!grid) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: grid.getBoundingClientRect().top + window.scrollY - 130, behavior: calm ? "auto" : "smooth" });
  if (title) {
    if (!title.hasAttribute("tabindex")) title.setAttribute("tabindex", "-1");
    title.focus({ preventScroll: true });
  }
}

/**
 * Home page "wall": the first 24 items to buy from the big grid's own first page, as small photos under the banner, so a shopper sees at
 * once how wide the range is. It makes no request of its own. While the grid's list is on its way it holds the wall's place (so the
 * page below does not jump when the photos arrive); it then shows nothing at all with fewer than six items. The photos are taken once,
 * from the first page, so a later page never grows the wall. Each photo opens its product.
 */
export function VarietyWall({
  items,
  count,
  currency,
  a,
  waiting,
}: {
  items: Product[];
  /** The live "to buy today" number, when the page has it. */
  count: number;
  currency: Currency;
  a: CardActions;
  /** The list has not arrived yet: show the empty frame of the wall. */
  waiting: boolean;
}) {
  const first = useRef<Product[] | null>(null);
  if (!first.current && items.length) first.current = items.filter(buyable).slice(0, SHOWN);
  const shown = first.current ?? [];
  if (waiting && !shown.length)
    return (
      <section className="sf-wall" data-wait aria-hidden>
        <div className="sf-wall__head" />
        <ul className="sf-wall__grid" />
      </section>
    );
  if (shown.length < LEAST) return null;
  return (
    <section className="sf-wall" aria-label="A look at the range">
      <div className="sf-wall__head">
        <p className="sf-wall__count">
          {count > 0 ? (
            <>
              <b>{count}</b> to buy today
            </>
          ) : (
            "A look at the range"
          )}
        </p>
        <button type="button" className="sf-link" onClick={seeAll}>
          See them all
        </button>
      </div>
      <ul className="sf-wall__grid">
        {shown.map((p) => (
          <li key={p.id} className="sf-wall__tile">
            <ProductLink p={p} a={a} className="sf-wall__link" label={`${p.name}, ${price(p.priceCents, currency)}`}>
              <ProductImage p={p} label={false} tiny />
            </ProductLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
