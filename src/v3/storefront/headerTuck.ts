import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { isOn } from "../../features";

const PHONE = "(max-width: 640px)";
const watchWidth = (changed: () => void) => {
  const query = window.matchMedia?.(PHONE);
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
};
/** Flag "phoneHeader": whether the shop shows the phone's two-row header, with the section tabs under it instead of inside it. */
export const usePhoneHeader = () => useSyncExternalStore(watchWidth, () => isOn("phoneHeader") && !!window.matchMedia?.(PHONE).matches);

/** Scrolled this far down before the logo row tucks away, so the top of the page always shows the whole header. */
const TUCK_AFTER = 240;
/** Pixels of scroll in one direction before the header changes, so a shaky thumb doesn't make it flicker. */
const JITTER = 6;

/**
 * Phones: the header (logo, cart, search, sections) is a quarter of the screen. Scrolling down slides the logo row away and keeps
 * the search and sections (only the search with the flag "phoneHeader"); scrolling up brings it back. Returns the header's style:
 * `--tuck` is the logo row's height, and `tucked` adds the class that slides it up.
 */
export function useHeaderTuck(header: RefObject<HTMLElement | null>, search: RefObject<HTMLElement | null>) {
  const [tucked, setTucked] = useState(false);
  const [tuck, setTuck] = useState(0);

  useEffect(() => {
    const phone = window.matchMedia(PHONE);
    // where the page was scrolled to, read with the first measure below (reading it now would also lay the page out)
    let last: number | null = null;
    let frame = 0;
    const measure = () => {
      const h = header.current?.getBoundingClientRect().top ?? 0;
      const s = search.current?.getBoundingClientRect().top ?? 0;
      setTuck(phone.matches ? Math.max(0, Math.round(s - h - 6)) : 0);
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const y = window.scrollY;
        const before = last ?? y;
        if (!phone.matches || y < TUCK_AFTER) setTucked(false);
        else if (y > before + JITTER) setTucked(true);
        else if (y < before - JITTER) setTucked(false);
        else return;
        last = y;
      });
    };
    // the first measure once the header has been laid out (a resize observer reports it before it is painted), not straight away:
    // reading positions while the page is being built makes the browser lay it all out an extra time
    const start = () => {
      last ??= window.scrollY;
      measure();
    };
    const first = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(start);
    if (first && header.current) first.observe(header.current);
    else start();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measure);
    phone.addEventListener("change", measure);
    return () => {
      cancelAnimationFrame(frame);
      first?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measure);
      phone.removeEventListener("change", measure);
    };
  }, [header, search]);

  return { tucked: tucked && tuck > 0, tuck };
}
