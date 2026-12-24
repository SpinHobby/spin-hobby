import { Link } from "react-router-dom";
import { pageHeading } from "../../components/shop/productName";
import type { Product } from "../types";
import { seriesPath } from "./landing";

/** The top of a product page's buy column (flag productHeading): "Series · Maker", then the heading. The category is in the breadcrumb. */
export function ProductHeading({ p }: { p: Product }) {
  return (
    <>
      {(p.series || p.manufacturer) && (
        <div className="sf-pp__eyebrow">
          {/* one item of the row, so a long line wraps as text and the dot stays between the two */}
          <span>
            {p.series && (
              <Link className="sf-link" to={seriesPath(p.series)}>
                {p.series}
              </Link>
            )}
            {p.series && p.manufacturer && " · "}
            {p.manufacturer}
          </span>
        </div>
      )}
      <h1 className="sh-display sf-pp__name">{pageHeading(p)}</h1>
    </>
  );
}
