/**
 * The shop's own mascot at a few earned moments (flag "livelyMotion"). Every picture here is decoration: no alt, hidden from screen
 * readers, never takes a press, fixed width and height, absolutely placed so nothing moves (the end-of-grid note is the one that has
 * a place of its own). Only the official art in MASCOTS. Nothing loops, and everything that is created is removed again.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { isRestoring } from "../../components/hooks";
import { MASCOTS } from "../mascots";
import { livelyCalm } from "./motion";

// the chibi's real size is 776 x 918: a box of the same shape, never stretched
const chibiWidth = (height: number) => Math.round((height * 776) / 918);

/** Free shipping reached (D1): she rises from behind the bar's right end, three sparkles pop beside her. The cart removes this after
 *  its exit. `leaving` plays the fade. */
export function ShipCheer({ leaving }: { leaving: boolean }) {
  return (
    <span className="sf-ship-cheer" data-state={leaving ? "closing" : undefined} aria-hidden>
      <span className="sf-ship-cheer__clip">
        <img src={MASCOTS.chibi} alt="" width={chibiWidth(44)} height={44} decoding="async" />
      </span>
      <img className="sf-ship-cheer__s sf-ship-cheer__s--1" src={MASCOTS.sparkleSmall} alt="" width={9} height={12} decoding="async" />
      <img className="sf-ship-cheer__s sf-ship-cheer__s--2" src={MASCOTS.sparkle} alt="" width={9} height={14} decoding="async" />
      <img className="sf-ship-cheer__s sf-ship-cheer__s--3" src={MASCOTS.sparkleSmall} alt="" width={9} height={12} decoding="async" />
    </span>
  );
}

/** Her head over the add toast's top edge, at its left corner (D4). Shown 120 ms after the toast lands, and only when the toast sits
 *  at least 24 px below the header's bottom edge (on a phone it sits right under the header, so she is skipped). Nothing under
 *  reduced motion. Lives inside the toast, so it leaves with it. */
export function ToastPeek({ headerRef }: { headerRef: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!livelyCalm()) return;
    const t = window.setTimeout(() => {
      const toastTop = ref.current?.parentElement?.getBoundingClientRect().top;
      const headerBottom = headerRef.current?.getBoundingClientRect().bottom ?? 0;
      // one mascot on screen at a time: not while the end note, the empty-search clover or the shipping cheer is in view
      const busy = Array.from(document.querySelectorAll(".sf-end, .sf-empty--mascot, .sf-ship-cheer")).some((n) => {
        const r = n.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight;
      });
      if (!busy && toastTop !== undefined && toastTop - headerBottom >= 24) setShown(true);
    }, 120);
    return () => window.clearTimeout(t);
  }, [headerRef]);
  if (!livelyCalm()) return null; // not rendered at all under reduced motion (or with the flag off)
  return (
    <span ref={ref} className="sf-toast-peek" aria-hidden>
      {shown && <img src={MASCOTS.chibi} alt="" width={chibiWidth(34)} height={34} decoding="async" />}
    </span>
  );
}

/** The end of the grid (D3): the "Good Luck!" clover and one line, once every piece is shown. `total` is the live count. Its entrance
 *  plays once when it scrolls into view (one observer, disconnected after it fires). Hidden before that only while the observer is
 *  really watching it; a timer shows it at once if it is already on screen but the observer has not answered. Without the observer,
 *  or under reduced motion, picture and line are simply there. */
export function EndOfGrid({ total }: { total: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"plain" | "wait" | "in">("plain");
  // a layout effect: the note is never painted once and then hidden. Coming back with Back, nothing plays again.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !livelyCalm() || isRestoring() || typeof IntersectionObserver === "undefined") return;
    setPhase("wait");
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      window.clearTimeout(timer);
      setPhase("in");
    });
    io.observe(el);
    const timer = window.setTimeout(() => {
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight && r.bottom > 0) {
        io.disconnect();
        setPhase("in");
      }
    }, 1500);
    return () => {
      io.disconnect();
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div ref={ref} className="sf-end" data-enter={phase === "plain" ? undefined : phase}>
      <img className="sf-end__mascot" src={MASCOTS.goodLuck} alt="" width={96} height={95} loading="lazy" decoding="async" aria-hidden />
      <p>You have seen all {total} pieces. Good luck on your hunt!</p>
    </div>
  );
}
