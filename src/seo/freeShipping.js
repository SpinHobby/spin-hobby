// The free-shipping amount in Google's descriptions. Plain JavaScript (with freeShipping.d.ts beside it) so the build step
// (scripts/generate-seo.mjs) and the app (src/v3/storefront/landing.ts) say the same.

/** Writes the amount ("$75") where the text has {freeShipping}; null (the shop offers no free shipping) leaves that part out. */
export function fillFreeShipping(text, amount) {
  return amount === null ? text.replace(/[,;] free shipping over \{freeShipping\}/g, "") : text.replace(/\{freeShipping\}/g, () => amount);
}
