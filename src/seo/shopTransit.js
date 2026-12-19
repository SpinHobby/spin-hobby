// The shop's own flat Standard and Express shipping: how many business days each takes in transit within Canada, after the
// handling days. Plain JavaScript (with shopTransit.d.ts beside it), like condition.js, so the app (src/v3/shopTransit.ts, which
// adds the wording) and the build step (scripts/generate-seo.mjs, the prebuilt product pages' structured data) read the same
// figures: change them here and every promise changes together. `npm run test:seo` checks the prebuilt pages against them.
export const SHOP_TRANSIT = Object.freeze({
  standard: Object.freeze({ min: 5, max: 7 }),
  express: Object.freeze({ min: 2, max: 3 }),
});
