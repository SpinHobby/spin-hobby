/** How sections.json writes the free-shipping promise: filled in, or left out when the shop offers no free shipping. */
export declare const FREE_SHIPPING_SLOT: string;
/** ", free shipping over $75" for "$75", or "" for null. */
export declare function freeShippingPromise(freeShipping: string | null): string;
/** The search copy of a series page (see seriesText.js). */
export declare function seriesText(
  name: string,
  /** The series' Japanese title, when the shop has entered one among its alternate names. */
  japanese: string | null | undefined,
  /** The free-shipping amount as shoppers read it ("$75"); null when the shop offers none. */
  freeShipping: string | null,
): {
  /** "Frieren (葬送のフリーレン)", or the name alone. */
  fullName: string;
  /** Has the Japanese title only where the whole still fits in Google's results. */
  title: string;
  description: string;
};
