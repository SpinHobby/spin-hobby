import { flushSync } from "react-dom";
import { keepShift, keptPlace, placeOf } from "./keepPlace.js";
import type { LayoutSection } from "./layout";

// Flag "lazyRows": what the home page's waiting blocks share (LazyBlock.tsx explains them). One list of the blocks still waiting, in page
// order, and one rule: a block is never shown while one above it still waits. Showing them in order, and keeping what is on screen where
// it was, means a block's guessed height can never move what the visitor is looking at, whatever the browser (Safari has no scroll
// anchoring of its own).

/** The last height each block had, by block and window width (a block is taller on a phone than on a wide window). */
export const seen = new Map<string, number>();
// the window's width is read once and on each resize: reading it while React draws would make the browser lay the page out there and then
let width = typeof window === "undefined" ? 0 : window.innerWidth;
if (typeof window !== "undefined") window.addEventListener("resize", () => (width = window.innerWidth));
export const keyOf = (id: LayoutSection) => `${id}@${width}`;

/** How far below (and above) the window a waiting block is shown, in window heights. */
const AHEAD = 1;

interface Block {
  el: HTMLElement;
  show: () => void;
  /** The height to hold for it, from its width (the block's own guess), when it has none of its own yet. */
  size?: (width: number) => number | undefined;
}
/** Blocks drawn but not yet judged (they are judged together, at the start of the next frame, before it is painted). */
const fresh: Block[] = [];
/** The blocks waiting to be shown, in page order. */
const waiting: Block[] = [];
let allShown = false;
/** Whether revealLazyBlocks() has run: a block drawn after it does not wait. */
export const isAllShown = () => allShown;
/**
 * The visitor left the home page: on their next visit its far blocks wait again, instead of the whole page being drawn up front. The
 * first Tab, Ctrl/Cmd+F and print still draw everything then (their listeners stay), and find and links to highlighted text still
 * reach a waiting block (hidden="until-found" is set again on each one).
 */
export function waitAgain() {
  allShown = false;
}

export const findable = typeof document !== "undefined" && "onbeforematch" in document.documentElement;
let near: IntersectionObserver | null = null;

/**
 * Lets `el` wait to be shown; `show` draws it for good. Called from a layout effect, so before the first paint. Returns the undo (the block
 * was shown, or left the page).
 */
export function waitToShow(el: HTMLElement, show: () => void, size?: Block["size"]): () => void {
  const block: Block = { el, show, size };
  if (!fresh.length) requestAnimationFrame(judge);
  fresh.push(block);
  // findable at once, not at the next frame: Chrome looks for a link's highlighted text (/#:~:text=...) only in the first moments after
  // the page loads, and a block that is content-visibility: hidden without until-found is out of reach of every search
  if (findable) el.setAttribute("hidden", "until-found");
  const onMatch = () => showUpTo(block); // find found something inside: shown (with every block above it) before the browser scrolls to it
  el.addEventListener("beforematch", onMatch);
  return () => {
    drop(fresh, block);
    drop(waiting, block);
    near?.unobserve(el);
    el.removeEventListener("beforematch", onMatch);
    el.removeAttribute("hidden");
  };
}

const drop = (list: Block[], block: Block) => {
  const i = list.indexOf(block);
  if (i >= 0) list.splice(i, 1);
};

/**
 * The blocks React has just put on the page: all their places are read first, then written, so the browser lays the page out once for
 * all of them, not once per block. One near the first screen already (the rows above it are short) is shown before the first paint, so
 * nothing pops in; the others wait.
 */
function judge() {
  const batch = fresh.splice(0).filter((b) => b.el.isConnected);
  if (!batch.length) return;
  const places = batch.map((b) => (b.el.getClientRects().length ? b.el.getBoundingClientRect() : null));
  let nearest: Block | null = null;
  batch.forEach((b, i) => {
    const at = places[i];
    // a block with nothing in it yet (its row is still loading) has no place to judge by: it waits, and is shown when it comes near
    if (at && at.top < window.innerHeight) nearest = b;
    const height = at && b.size?.(at.width);
    if (height) b.el.style.setProperty("--lazy-h", `${Math.round(height)}px`);
    let i2 = waiting.length;
    while (i2 > 0 && waiting[i2 - 1].el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_PRECEDING) i2--;
    waiting.splice(i2, 0, b);
    near ??= new IntersectionObserver(onNear, { rootMargin: `${AHEAD * 100}% 0px` });
    near.observe(b.el);
  });
  if (nearest) showUpTo(nearest);
  listenOnce();
  idleLater();
}

/**
 * Whether a block is shown as it comes near the window. Not while the page is still loading and the visitor has not scrolled: the second
 * screen then waits for the first scroll (or for the page to settle), so the work of loading the page and drawing its first screen is not
 * shared with it. Waking up looks at every waiting block afresh.
 */
let awake = false;
function wake() {
  if (awake) return;
  awake = true;
  for (const b of waiting) {
    near?.unobserve(b.el);
    near?.observe(b.el);
  }
}

function onNear(entries: IntersectionObserverEntry[]) {
  if (!awake) return;
  const hits = entries.filter((e) => e.isIntersecting).map((e) => waiting.findIndex((b) => b.el === e.target));
  const last = Math.max(-1, ...hits);
  if (last >= 0) showUpTo(waiting[last]);
}

/**
 * Shows `upto` and every block above it still waiting (all of them when null), in one go, and keeps what is on screen where it was: the
 * first box of the page's main column still on screen is put back where it was, whatever the blocks above it turned out to measure.
 * When none is (the visitor is below the column, in the footer, which with the email sign-up is taller than a phone's screen), the
 * column's end is put back instead, so the footer stays where it was too.
 */
function showUpTo(upto: Block | null) {
  const end = upto ? waiting.indexOf(upto) + 1 : waiting.length;
  if (end <= 0) return;
  const going = waiting.splice(0, end);
  const column = going[0].el.parentElement;
  const boxes = column ? [...column.children] : [];
  const columnBottom = () => column?.getBoundingClientRect().bottom ?? 0;
  const { index, before } = keptPlace(
    boxes.map((c) => c.getBoundingClientRect()),
    columnBottom(),
  );
  const kept = index >= 0 ? boxes[index] : column;
  flushSync(() => going.forEach((b) => b.show()));
  if (!kept?.isConnected) return;
  const shift = keepShift(before, placeOf(index, boxes[index]?.getBoundingClientRect().top ?? 0, columnBottom()));
  if (shift) window.scrollBy(0, shift);
}

/**
 * Blocks drawn while the rows above them have not arrived (LazyBlock's `hold`): not yet in the waiting list, since where they will be is
 * not known, but already findable, and shown by revealLazyBlocks() like the others.
 */
const held = new Set<() => void>();

/** Keeps a held block findable; `show` draws it for good. Returns the undo (it stopped being held, was shown, or left the page). */
export function holdToShow(el: HTMLElement, show: () => void): () => void {
  held.add(show);
  listenOnce(); // so a first Tab or Ctrl/Cmd+F now draws the whole page
  if (findable) el.setAttribute("hidden", "until-found");
  // find found something in it: the whole page is drawn (where its blocks will be is not known yet), then the browser scrolls to it
  const onMatch = () => revealLazyBlocks();
  el.addEventListener("beforematch", onMatch);
  return () => {
    held.delete(show);
    el.removeEventListener("beforematch", onMatch);
    el.removeAttribute("hidden");
  };
}

/** Shows every waiting block at once, before something that needs the whole page laid out (a jump to a place far down, the keyboard). */
export function revealLazyBlocks() {
  allShown = true;
  judge();
  const holding = [...held];
  held.clear();
  flushSync(() => holding.forEach((show) => show()));
  showUpTo(null);
}

/**
 * Once the page has loaded and settled (SETTLE after the load event, by then the first products are on screen), the waiting blocks are
 * shown one by one, from the top, in the browser's idle moments. So a screen reader's own reading keys (which the page never hears), Safari's find and a visitor who does not scroll all get
 * the whole page within a few seconds, while the first screen still loads and draws without them.
 */
let idling = false;
const SETTLE = 1500;
function idleLater() {
  if (idling || typeof window === "undefined" || !waiting.length) return;
  idling = true;
  const step = () => {
    if (!waiting.length) {
      idling = false;
      return;
    }
    showUpTo(waiting[0]);
    later(step);
  };
  const start = () =>
    setTimeout(() => {
      wake();
      later(step);
    }, SETTLE);
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
const later = (fn: () => void) => {
  if ("requestIdleCallback" in window) window.requestIdleCallback(fn, { timeout: 3000 });
  else setTimeout(fn, 200);
};

let listening = false;
/** Shows every block on the first Tab, Ctrl/Cmd+F or print. */
function listenOnce() {
  if (listening) return;
  listening = true;
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Tab" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")) revealLazyBlocks();
    },
    true,
  );
  window.addEventListener("beforeprint", revealLazyBlocks);
  window.addEventListener("scroll", wake, { once: true, passive: true });
}

/**
 * The height the product grid will take, from its width and how many cards it has (measured 2026-12-19 at 390, 768, 1280 and 1600 px:
 * cards about 190 px wide, 150 px in the smaller cards, each the photo's width plus 108 or 76 px of words, rows 26 or 18 px apart, plus
 * the heading and the "Show more" line). Only a guess, held until the grid is drawn; within a few percent on those widths.
 */
export function gridGuess(width: number, cards: number, compact: boolean) {
  if (!width || !cards) return undefined;
  const cols = Math.max(compact ? 3 : 2, Math.round(width / (compact ? 150 : 190)));
  const gap = compact ? 8 : 16;
  const cardW = (width - gap * (cols - 1)) / cols;
  const rows = Math.ceil(cards / cols);
  return 200 + rows * (cardW + (compact ? 76 : 108)) + (rows - 1) * (compact ? 18 : 26);
}
