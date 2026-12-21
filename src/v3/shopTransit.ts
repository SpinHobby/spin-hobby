import { SHOP_TRANSIT } from "../seo/shopTransit.js";

/**
 * The shop's own flat Standard and Express shipping: how many business days each takes in transit within Canada, after the handling
 * days. The figures live in src/seo/shopTransit.js, which the build (scripts/generate-seo.mjs) reads too. The one source for the
 * product page's "arrives around" line and its structured data, checkout's option text, the confirmation page, the Christmas notice
 * (holidayDelivery.ts), the admin's shipping labels and the prebuilt product pages. Live courier rates bring their own days. The shop
 * has no transit figure for the US, so these are promised for Canadian addresses only.
 */
export { SHOP_TRANSIT };

export type ShopMethod = keyof typeof SHOP_TRANSIT;

/** "5–7" */
export const transitRange = (method: ShopMethod) => `${SHOP_TRANSIT[method].min}–${SHOP_TRANSIT[method].max}`;

/** "5–7 business days, tracked": checkout's and the confirmation page's words for a flat option. */
export const shopOptionTime = (method: ShopMethod) => `${transitRange(method)} business days, tracked`;
