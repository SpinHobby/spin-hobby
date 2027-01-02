// A series page's Google title and description, and the series' name as the page's text writes it. Plain JavaScript (with
// seriesText.d.ts beside it) so the build step (scripts/generate-seo.mjs) and the app (src/v3/storefront/landing.ts) say the same.

import { fillFreeShipping } from "./freeShipping.js";

/** Google cuts a longer title off in its results. */
const TITLE_MAX = 60;

export function seriesText(name, japanese, freeShipping) {
  const fullName = japanese ? `${name} (${japanese})` : name;
  const english = `${name} Merch & Figures in Canada`;
  const both = `${english} | ${japanese} | Spin Hobby`;
  return {
    fullName,
    title: japanese && both.length <= TITLE_MAX ? both : `${english} | Spin Hobby`,
    description: `Official ${fullName} figures, plushies and goods at Spin Hobby, a Canadian anime shop. ${fillFreeShipping("Authentic and licensed, free shipping over {freeShipping}.", freeShipping)}`,
  };
}
