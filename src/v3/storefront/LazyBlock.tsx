import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { LayoutSection } from "./layout";
import { findable, isAllShown, keyOf, listenOnce, seen, waiting } from "./lazyBlocks";

/*
 * Flag "lazyRows": a home page block far below the first screen costs nothing until the visitor nears it. It is on the page (React has
 * drawn it, its data is loaded) but the browser neither lays it out nor paints it: its box has content-visibility: hidden
 * (storefront.scss "sf-lazy") and holds a height in its place. A screen before it comes into view it is shown for good.
 * Measured on a phone (2026-12-19): content-visibility: auto does not do this, because Chrome lays out new content once before it
 * decides it is off screen, which was the whole cost.
 *
 * What still reaches a waiting block:
 * - in-page find: the box is hidden="until-found" where the browser knows it (Chrome, Edge, Firefox), so find shows the block it found;
 * - the keyboard: the first Tab (or Ctrl/Cmd+F, or printing) shows every block, so the focus order is the page's own;
 * - links to a place on the page (/#events) and Back to a place already seen: the page is then drawn whole, as without the flag;
 * - in-page jumps (the wall's "See them all"): they call revealLazyBlocks() first, so they land where they aim.
 *
 * The height a waiting block holds is the one it had when last drawn on this width (kept here for the page's next drawing), else the
 * guess below; a wrong guess only moves what is below it, off screen, when the block is shown.
 */

/** Usual heights on a phone (390 px wide, sample shop, 2026-12-19), in px: only a first guess. */
const GUESS: Partial<Record<LayoutSection, number>> = {
  trust: 80,
  preorders: 500,
  lists: 610,
  recent: 310,
  under35: 310,
  fresh: 310,
  series: 240,
  sold: 270,
  shop: 4700,
  about: 870,
  events: 490,
};
/** How far below (and above) the window a waiting block is shown, in window heights. */
const AHEAD = 1;

/**
 * One home block. `wait`: whether it may wait to be drawn (the plain home page, not a jump to a place on it or Back to one). `hold`:
 * the rows above it have not arrived yet, so where it will be is not known; it keeps waiting until they have.
 */
export function LazyBlock({ id, wait, hold, children }: { id: LayoutSection; wait: boolean; hold: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(() => !wait || isAllShown() || typeof IntersectionObserver === "undefined");
  // a page that stops being the plain home page (a category picked) shows its blocks straight away
  if (!wait && !shown) setShown(true);

  useLayoutEffect(() => {
    const el = ref.current;
    if (shown || !el || hold) return;
    const show = () => setShown(true);
    // near the first screen already (the rows above it are short): shown before the first paint, so nothing pops in. A block with
    // nothing in it yet (its row is still loading) has no place to judge by: it waits, and is shown when it comes near.
    if (el.getClientRects().length && el.getBoundingClientRect().top < window.innerHeight * AHEAD) return show();
    listenOnce();
    waiting.add(show);
    if (findable) el.setAttribute("hidden", "until-found");
    // find found something inside: shown before the browser scrolls to it
    const onMatch = () => flushSync(show);
    el.addEventListener("beforematch", onMatch);
    const near = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && show(), {
      rootMargin: `${AHEAD * 100}% 0px`,
    });
    near.observe(el);
    return () => {
      waiting.delete(show);
      near.disconnect();
      el.removeEventListener("beforematch", onMatch);
      el.removeAttribute("hidden");
    };
  }, [shown, hold]);

  // the height it had, for the next time the page is drawn (only while shown: a waiting block's height is the guess)
  useEffect(() => {
    const el = ref.current;
    if (!shown || !el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([entry]) => {
      seen.set(keyOf(id), Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height));
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [id, shown]);

  const height = seen.get(keyOf(id)) ?? GUESS[id] ?? 400;
  return (
    <div
      ref={ref}
      className="sf-lazy"
      data-block={id}
      data-waiting={shown ? undefined : ""}
      style={shown ? undefined : ({ "--lazy-h": `${height}px` } as CSSProperties)}
    >
      {children}
    </div>
  );
}
