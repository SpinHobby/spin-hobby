import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { countAtPrice } from "./data";
import { PRICE_ENTRIES, pricePath } from "./priceRanges";
import "./PriceEntries.scss";

/** How far below the window the row may be when it asks for its counts. */
const AHEAD = "400px 0px";

/**
 * "Shop by price", under the series tiles (flag "priceEntries"): one link per price range with something to buy or pre-order, each to the
 * shop filtered to that range. The counts are a small request per range, so they are asked for only once the row is near the screen; until
 * they arrive the row holds its place. With no range left, or if the counts fail, there is no row.
 */
export function PriceEntries({ onOpen }: { onOpen: (path: string) => void }) {
  const row = useRef<HTMLElement>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = row.current;
    if (near || !el) return;
    const watch = new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && setNear(true), { rootMargin: AHEAD });
    watch.observe(el);
    return () => watch.disconnect();
  }, [near]);
  const { data, isError } = useQuery({
    queryKey: ["products", "price-entries"],
    enabled: near,
    staleTime: 60_000,
    queryFn: () => Promise.all(PRICE_ENTRIES.map(async (entry) => ({ entry, count: await countAtPrice(entry.name) }))),
  });
  const entries = data?.filter((x) => x.count > 0);
  if (isError || entries?.length === 0) return null;
  return (
    <section ref={row} className="sf-prices" aria-labelledby="prices-title" aria-busy={!entries}>
      <div className="sf-section-head">
        <h2 id="prices-title" className="sh-display">
          Shop by price
        </h2>
      </div>
      <ul className="sf-prices__list">
        {entries
          ? entries.map(({ entry, count }) => (
              <li key={entry.slug}>
                <a
                  className="sf-prices__entry"
                  href={pricePath(entry)}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                    e.preventDefault();
                    onOpen(pricePath(entry));
                  }}
                >
                  <b>{entry.name} (CAD)</b>
                  <small>
                    {count} item{count === 1 ? "" : "s"}
                  </small>
                </a>
              </li>
            ))
          : PRICE_ENTRIES.map((entry) => <li key={entry.slug} className="sh-skeleton sf-prices__entry" aria-hidden />)}
      </ul>
    </section>
  );
}
