import type { ReactNode } from "react";
import { isOn } from "../../features";
import "./HomeTop.scss";

/** The category panel and the product column (`children`), under the home page's banner when it goes on top (bannerPlace.ts). They are
 *  the same elements with or without `top`, so nothing in them is drawn again when the visitor goes from the home page to a category. */
export function ShopBody({ top, children }: { top: ReactNode; children: ReactNode }) {
  const body = <div className="sf-wrap sf-body">{children}</div>;
  if (!isOn("denseHome")) return body;
  return (
    <main>
      {top && <div className="sf-wrap sf-top">{top}</div>}
      {body}
    </main>
  );
}

/** Holds the place of the banner and the two promo boxes (HeroRow) while the home page loads, so the panel below does not move when
 *  they arrive. */
export function HeroWait() {
  const promo = (
    <div className="sf-promo sh-skeleton">
      <span className="sf-promo__title sh-display">&nbsp;</span>
    </div>
  );
  return (
    <div className="sf-hero" aria-hidden>
      <div className="sf-hero__banner sh-skeleton" />
      <div className="sf-promos">
        {promo}
        {promo}
      </div>
    </div>
  );
}
