// Tests for src/v3/storefront/keepPlace.js: how far the home page scrolls to keep what the visitor sees where it is, when rows drawn late
// (flag "lazyRows") change the page above them, and where Back or a link to a place on the page puts the window.
// Run with `npm run test:scroll` (Node's own test runner; the website has no other test setup).
import { test } from "node:test";
import assert from "node:assert/strict";
import { anchorIndex, keepShift, landingY } from "../src/v3/storefront/keepPlace.js";

test("the first box of the column still on screen is the one kept in place", () => {
  // bottoms relative to the window's top: the first two are scrolled past, the third reaches into the window
  assert.equal(anchorIndex([-900, -10, 240, 1300]), 2);
  assert.equal(anchorIndex([120, 800]), 0);
  // a box whose bottom sits exactly at the window's top is off screen
  assert.equal(anchorIndex([-300, 0, 5]), 2);
});

test("in the footer, below the whole column, nothing in the column is kept (its end is, see keepShift)", () => {
  assert.equal(anchorIndex([-4000, -2500, -120]), -1);
  assert.equal(anchorIndex([]), -1);
});

test("a block drawn above the kept box scrolls the page by exactly what it grew or shrank", () => {
  // the kept box was 180 px below the window's top; the rows above came out 430 px taller than the height they held
  assert.equal(keepShift(180, 610), 430);
  // and when they came out shorter, the page scrolls back up
  assert.equal(keepShift(180, -95), -275);
});

test("the footer stays put when late rows are drawn while the visitor is in it (fix-up 7655d56)", () => {
  // a phone, overflow-anchor off, the visitor reading the email form: the column ends 300 px above the window's top
  const columnBottomBefore = -300;
  // the waiting rows are drawn and the column grows by 2,150 px, so its end (and the footer under it) moves down by as much
  const columnBottomAfter = columnBottomBefore + 2150;
  const index = anchorIndex([-5200, -3100, -300]);
  assert.equal(index, -1, "no box of the column is on screen");
  const shift = keepShift(columnBottomBefore, columnBottomAfter);
  assert.equal(shift, 2150, "the page scrolls down by the growth");
  // after scrolling by it, the column's end (and so the footer) is back where it was relative to the window
  assert.equal(columnBottomAfter - shift, columnBottomBefore);
});

test("a move under a pixel is left alone, so rounding never nudges the page", () => {
  assert.equal(keepShift(100, 100), 0);
  assert.equal(keepShift(100, 100.6), 0);
  assert.equal(keepShift(100, 99.2), 0);
  assert.equal(keepShift(100, 101), 1);
  assert.equal(keepShift(100, 99), -1);
});

test("Back and links to a place land on it, within the page", () => {
  assert.deepEqual(landingY(4210.4, 9000), { y: 4210, reachable: true });
  // the events panel at the end of the page: as far as the page goes, and the place is not reachable yet
  assert.deepEqual(landingY(6200, 5180), { y: 5180, reachable: false });
  // Back to a place far down while the rows are still on their way (the page is still short): not at the top, as far down as it goes
  assert.deepEqual(landingY(9200, 2300), { y: 2300, reachable: false });
  // never above the top of the page, and a page shorter than the window cannot scroll at all
  assert.deepEqual(landingY(-40, 3000), { y: 0, reachable: true });
  assert.deepEqual(landingY(300, -200), { y: 0, reachable: false });
});
