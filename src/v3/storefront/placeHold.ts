import { landingY } from "./keepPlace.js";

/*
 * Landing where the shopper meant on the home page, while it is still filling in. A link to a place on it (/#events) and Back from a
 * product both aim at something that may not be on the page yet (its data is on the way) or that rows arriving above it will push
 * down. One scroll at the first moment lands short (or at the top, when the page is not yet long enough), so the place is held: put
 * where it belongs at every frame until the page has stopped changing for a moment, and let go at once when the visitor scrolls,
 * touches, clicks or presses a key.
 */

/** Where the visitor was, to put them back there (Back). */
export interface Place {
  /** The window's scroll then: used only when nothing on the page can be found again. */
  y: number;
  /** What was on screen: a product link (by its address) or a block of the page, by its section and its place among its twins. */
  href?: string;
  section?: string;
  index?: number;
  /** How far below the window's top it was, in px. */
  offset?: number;
}

/**
 * Let go once the page has not changed (no move, no new height) for this long, in ms; never hold a place longer than LONGEST once it is
 * on the page, and stop looking for one that has not come after FIND (a slow phone may take seconds to bring the rows).
 */
const QUIET = 1200;
const LONGEST = 8000;
const FIND = 20000;
/**
 * What ends the hold: the visitor acts (the page is theirs again), or the address changes (a jump to another #place on this page lands
 * at once, before React hears of it and starts that place's own hold, so this one must not pull the window back meanwhile).
 */
const INPUTS = ["wheel", "touchstart", "pointerdown", "keydown", "popstate", "hashchange"] as const;

/** A section's name that stays the same between two drawings of the page: its heading's id, else its first class. */
function sectionKey(el: Element) {
  const s = el.closest("section");
  return s ? s.getAttribute("aria-labelledby") || s.id || s.classList[0] || "" : "";
}
const drawn = (el: Element) => el.getBoundingClientRect().height > 0;
const onScreen = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
};
const candidates = (href: string | undefined, section: string) =>
  (href ? [...document.querySelectorAll(`main a[href="${CSS.escape(href)}"]`)] : [...document.querySelectorAll("main section")]).filter(
    (e) => sectionKey(e) === section && drawn(e),
  );

/** Where the visitor is now: the product link `href` they are opening if it is on screen, else the first block on screen. */
export function placeNow(href?: string): Place {
  const y = window.scrollY;
  let el = href ? [...document.querySelectorAll(`main a[href="${CSS.escape(href)}"]`)].find(onScreen) : undefined;
  if (!el) href = undefined;
  el ??= [...document.querySelectorAll("main section")].find(onScreen);
  if (!el) return { y };
  const section = sectionKey(el);
  return { y, href, section, index: Math.max(0, candidates(href, section).indexOf(el)), offset: el.getBoundingClientRect().top };
}

function findPlace(p: Place): Element | null {
  if (p.section === undefined) return null;
  const same = candidates(p.href, p.section);
  return same[p.index ?? 0] ?? same[0] ?? null;
}

/** Back to `place`: held there while the page fills in. Returns the undo (a new address, or the page left). */
export function holdPlace(place: Place): () => void {
  return hold(
    () => findPlace(place),
    () => place.offset ?? 0,
    place.y,
  );
}

/** A link to the element with this id (/#events): held at its top (less its scroll-margin) while the page fills in. Returns the undo. */
export function holdHash(id: string): () => void {
  return hold(
    () => document.getElementById(id),
    (el) => parseFloat(getComputedStyle(el).scrollMarginTop) || 0,
    null,
  );
}

/**
 * Jumps to another #place on this page (a link to #sold-title, the address's #place typed again) are held from the moment the address
 * changes: the new address reaches the page's own code only once React has drawn it, up to a few hundred ms later, while the big grid
 * may already be loading its next page above the place. Returns the undo.
 */
export function followHashJumps(): () => void {
  const onHash = () => {
    if (window.location.hash.length > 1) holdHash(decodeURIComponent(window.location.hash.slice(1)));
  };
  window.addEventListener("hashchange", onHash);
  return () => window.removeEventListener("hashchange", onHash);
}

/** The hold under way, if any: one at a time, a new one replaces it. */
let current: (() => void) | null = null;

function hold(find: () => Element | null, offsetOf: (el: Element) => number, fallbackY: number | null): () => void {
  current?.();
  let stopped = false;
  let frame = 0;
  const born = performance.now();
  let found = 0;
  let changedAt = born;
  let height = -1;
  /** Where the hold last left the window: a scroll that ends elsewhere while the page kept its height was not the hold's doing. */
  let heldY = window.scrollY;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (current === stop) current = null;
    cancelAnimationFrame(frame);
    for (const type of INPUTS) window.removeEventListener(type, stop, true);
    window.removeEventListener("scroll", onScroll);
  };
  // the visitor moved the page without a wheel, a touch, a click or a key (the scrollbar dragged in Firefox, assistive technology) or
  // the page's own code scrolled it: let go. A scroll the page itself causes as it fills in (its height changed) is not one.
  const onScroll = () => {
    if (Math.abs(window.scrollY - heldY) > 1 && document.documentElement.scrollHeight === height) stop();
  };
  for (const type of INPUTS) window.addEventListener(type, stop, { capture: true, passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });
  current = stop;
  const step = () => {
    if (stopped) return;
    const now = performance.now();
    const el = find();
    const page = document.documentElement.scrollHeight;
    if (page !== height) {
      height = page;
      changedAt = now;
    }
    const target = el ? el.getBoundingClientRect().top + window.scrollY - offsetOf(el) : fallbackY;
    if (target === null)
      changedAt = now; // not on the page yet: keep waiting for it
    else {
      found ||= now;
      const { y } = landingY(target, page - window.innerHeight);
      if (Math.abs(window.scrollY - y) >= 1) {
        window.scrollTo({ top: y, behavior: "instant" });
        changedAt = now;
      }
    }
    heldY = window.scrollY;
    if (now - changedAt > QUIET || (found ? now - found > LONGEST : now - born > FIND)) stop();
    else frame = requestAnimationFrame(step);
  };
  step();
  return stop;
}
