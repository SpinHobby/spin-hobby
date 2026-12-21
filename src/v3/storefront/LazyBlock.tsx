import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { LayoutSection } from "./layout";
import { holdToShow, isAllShown, keyOf, seen, waitToShow } from "./lazyBlocks";

/*
 * Flag "lazyRows": a home page block far below the first screen costs nothing until the visitor nears it. It is on the page (React has
 * drawn it, its data is loaded) but the browser neither lays it out nor paints it: its box has content-visibility: hidden
 * (storefront.scss "sf-lazy") and holds a height in its place. It is shown for good a screen before it comes into view, or, whatever the
 * visitor does, in the browser's idle moments once the page has loaded (lazyBlocks.ts), from the top down.
 * Measured on a phone (2026-12-19): content-visibility: auto does not do this, because Chrome lays out new content once before it
 * decides it is off screen, which was the whole cost.
 *
 * What still reaches a waiting block:
 * - in-page find: the box is hidden="until-found" where the browser knows it (Chrome, Edge, Firefox), so find shows the block it found;
 * - the keyboard: the first Tab (or Ctrl/Cmd+F, or printing) shows every block, so the focus order is the page's own;
 * - a screen reader's reading keys and Safari's find, which the page cannot hear: every block is shown within seconds of loading;
 * - links to a place on the page (/#events) and Back to a place already seen: the page is then drawn whole, as without the flag;
 * - in-page jumps (the wall's "See them all"): they call revealLazyBlocks() first, so they land where they aim.
 *
 * The height a waiting block holds is the one it had when last drawn on this width (kept for the page's next drawing), else its `size`
 * (the product grid works its height out from its cards), else the guess below. Blocks are shown in page order and what is on screen
 * is kept where it was (lazyBlocks.ts), so a wrong guess never moves what the visitor is looking at.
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

/**
 * One home block. `wait`: whether it may wait to be drawn (the plain home page, not its first block, not a jump to a place on it or Back
 * to one). `hold`: the rows above it have not arrived yet, so where it will be is not known; it keeps waiting until they have. `size`: its
 * height from its width, when it can work that out better than a fixed guess.
 */
export function LazyBlock({
  id,
  wait,
  hold,
  size,
  children,
}: {
  id: LayoutSection;
  wait: boolean;
  hold: boolean;
  size?: (width: number) => number | undefined;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const [shown, setShown] = useState(() => !wait || isAllShown() || typeof IntersectionObserver === "undefined");
  // a page that stops being the plain home page (a category picked), or a block that became the first one, is shown straight away
  if (!wait && !shown) setShown(true);

  useLayoutEffect(() => {
    const el = ref.current;
    if (shown || !el) return;
    // the whole page was asked for (first Tab, Ctrl/Cmd+F, print, a jump) while this block was held or not yet drawn: it does not wait
    if (isAllShown()) {
      setShown(true);
      return;
    }
    if (hold) return holdToShow(el, () => setShown(true));
    const known = seen.has(keyOf(id));
    return waitToShow(el, () => setShown(true), known ? undefined : (width) => sizeRef.current?.(width));
  }, [id, shown, hold]);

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
