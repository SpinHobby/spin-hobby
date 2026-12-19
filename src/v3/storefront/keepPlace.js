// The arithmetic that keeps what the visitor is looking at where it is while the home page changes under it: rows drawn late (flag
// "lazyRows", lazyBlocks.ts) and the page filling in under a link to a place on it or under Back (placeHold.ts). Plain JavaScript that
// reads no page, so a plain node test checks it (scripts/keep-place.test.mjs, npm run test:scroll); the page code measures and scrolls.

/**
 * Which box of the page's main column is kept in place while blocks above it change: the first one still on screen (its bottom below
 * the window's top), from their bottoms relative to the window, in page order. -1 when there is none: the visitor is below the column,
 * in the footer (with the email sign-up it is taller than a phone's screen), and the column's end is kept instead.
 * @param {readonly number[]} bottoms
 * @returns {number}
 */
export function anchorIndex(bottoms) {
  return bottoms.findIndex((bottom) => bottom > 0);
}

/**
 * How far to scroll so the kept place is back where it was: `before` and `after` are where it was relative to the window (the anchor's
 * top, or with no anchor the column's bottom) before and after the change. A move under a pixel is left alone (0), so rounding never
 * nudges the page.
 * @param {number} before
 * @param {number} after
 * @returns {number}
 */
export function keepShift(before, after) {
  const moved = after - before;
  return Math.abs(moved) >= 1 ? moved : 0;
}

/**
 * Where the window goes to put a place `offset` px below the window's top: `target` is the scroll that would do it exactly (the place's
 * distance from the top of the page minus the offset), `maxScroll` how far the page can scroll now. The scroll is kept within the page;
 * `reachable` is false while the page is too short for it (rows above or below are still on their way, or the place is near the end).
 * @param {number} target
 * @param {number} maxScroll
 * @returns {{ y: number; reachable: boolean }}
 */
export function landingY(target, maxScroll) {
  const max = Math.max(0, maxScroll);
  const y = Math.round(Math.min(Math.max(0, target), max));
  return { y, reachable: target <= max + 1 };
}
