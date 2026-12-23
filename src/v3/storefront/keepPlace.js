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
 * What is kept in place while blocks above it change (fix-up 7655d56), from the boxes of the page's main column (their tops and bottoms
 * relative to the window, in page order) and the column's bottom: the first box still on screen, by its top; or, when the visitor is
 * below the whole column (in the footer), the column's end. `index` is that box (-1 for the column's end) and `before` where it is now.
 * @param {readonly { top: number; bottom: number }[]} boxes
 * @param {number} columnBottom
 * @returns {{ index: number; before: number }}
 */
export function keptPlace(boxes, columnBottom) {
  const index = anchorIndex(boxes.map((b) => b.bottom));
  return { index, before: placeOf(index, boxes[index]?.top ?? 0, columnBottom) };
}

/**
 * Where the kept place is, relative to the window: the kept box's top, or with none (index -1) the column's bottom.
 * @param {number} index
 * @param {number} boxTop
 * @param {number} columnBottom
 * @returns {number}
 */
export function placeOf(index, boxTop, columnBottom) {
  return index >= 0 ? boxTop : columnBottom;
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

/**
 * The id a link to a place on the page aims at (#events gives "events"), or null when there is none: no hash, a bare "#", or one that
 * cannot be decoded (/#%E0%A4, a badly encoded link from elsewhere), which is treated as no hash rather than breaking the page.
 * @param {string} hash the address's hash, with its "#"
 * @returns {string | null}
 */
export function hashTarget(hash) {
  if (hash.length < 2) return null;
  try {
    return decodeURIComponent(hash.slice(1)) || null;
  } catch {
    return null;
  }
}
