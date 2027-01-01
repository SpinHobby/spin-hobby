// A series page's Google title and description, and the series' name as the page's text writes it. Plain JavaScript (with
// seriesText.d.ts beside it) so the build step (scripts/generate-seo.mjs) and the app (src/v3/storefront/landing.ts) say the same.

/** Google cuts a longer title off in its results. */
const TITLE_MAX = 60;

/** How sections.json writes the free-shipping promise; it is filled in, or left out when the shop offers no free shipping. */
export const FREE_SHIPPING_SLOT = ", free shipping over {freeShipping}";

export const freeShippingPromise = (freeShipping) => (freeShipping ? `, free shipping over ${freeShipping}` : "");

export function seriesText(name, japanese, freeShipping) {
  const fullName = japanese ? `${name} (${japanese})` : name;
  const english = `${name} Merch & Figures in Canada`;
  const both = `${english} | ${japanese} | Spin Hobby`;
  return {
    fullName,
    title: japanese && both.length <= TITLE_MAX ? both : `${english} | Spin Hobby`,
    description: `Official ${fullName} figures, plushies and goods at Spin Hobby, a Canadian anime shop. Authentic and licensed${freeShippingPromise(freeShipping)}.`,
  };
}
