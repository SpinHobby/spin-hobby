/** The search copy of a series page (see seriesText.js). */
export declare function seriesText(
  name: string,
  /** The series' Japanese title, when the shop has entered one among its alternate names. */
  japanese: string | null | undefined,
  /** The free-shipping amount as shoppers read it ("$75"). */
  freeShipping: string,
): {
  /** "Frieren (葬送のフリーレン)", or the name alone. */
  fullName: string;
  /** Has the Japanese title only where the whole still fits in Google's results. */
  title: string;
  description: string;
};
