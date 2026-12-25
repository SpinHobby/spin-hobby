/** One version of a traffic test, as GET /admin/analytics/tests counts it. */
export interface VersionRow {
  version: "a" | "b";
  visits: number;
  productViews: number;
  addToCarts: number;
  checkouts: number;
}

/** What each version needs before the two are worth comparing: below this, chance alone moves the rates a lot. */
export const MIN_VISITS = 1000;
export const MIN_CARTS = 100;

/** Whether either version still has too little to compare. */
export const tooSmall = (versions: VersionRow[]) => versions.some((v) => v.visits < MIN_VISITS || v.addToCarts < MIN_CARTS);

/** A step per 100 visits, to compare versions that did not get the same number of visits (null before any visit). */
export const perHundredVisits = (count: number, visits: number) => (visits > 0 ? ((count / visits) * 100).toFixed(1) : null);
