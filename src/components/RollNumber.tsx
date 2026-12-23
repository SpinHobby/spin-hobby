import { useEffect, useState, type CSSProperties } from "react";
import { livelyOn } from "./hooks";

/** The value as a number, to know which way a change went (up when it grew). Anything that is not part of a number is ignored. */
const asNumber = (text: string) => parseFloat(text.replace(/[^0-9.]/g, "")) || 0;
const letters = (text: string) => text.replace(/[0-9]/g, "");
const isDigit = (c: string | undefined) => !!c && c >= "0" && c <= "9";

const ROLL_MS = 450; // longer than the roll and its last stagger; the picture of the old digits is dropped then

interface Rolled {
  now: string;
  before: string;
  up: boolean;
  seq: number;
  on: boolean;
}

/**
 * A number whose changed digits slide into place (flag "livelyMotion"; the cart badge, the drawer's subtotal, the amount left for free
 * shipping, the wishlist count; `still` shows a change without rolling it). `value` is the exact text to show ("3", "$45.00 CAD"). The real value is always in the page as plain
 * text for screen readers (the moving picture is `aria-hidden`; `live` makes that text a polite live region). Only the old and the new
 * digit are ever drawn, one above the other for a moment: nothing counts through the values in between, so a price is never wrong.
 * Digits are lined up from the right and the right-most changed one moves first. The first showing never moves. With the flag off, or
 * for "reduce motion", it is just the text.
 */
export function RollNumber({ value, live = false, still = false }: { value: string; live?: boolean; still?: boolean }) {
  const active = livelyOn();
  const [state, setState] = useState<Rolled>({ now: value, before: value, up: true, seq: 0, on: false });
  if (state.now !== value) {
    // `still` (a value that is still loading) and a change of currency or sign (the text around the digits changed) are not an amount
    // going up or down: the new text just appears
    const roll = !still && letters(value) === letters(state.now);
    setState({ now: value, before: state.now, up: asNumber(value) >= asNumber(state.now), seq: state.seq + 1, on: roll });
  }
  const { seq, on } = state;
  useEffect(() => {
    if (!on) return;
    const t = window.setTimeout(() => setState((s) => (s.seq === seq ? { ...s, on: false } : s)), ROLL_MS);
    return () => window.clearTimeout(t);
  }, [on, seq]);
  if (!active) return <>{value}</>;

  const rolling = on && state.now === value;
  const now = Array.from(value);
  const before = Array.from(state.before);
  let rank = 0; // 0 for the right-most digit that changed
  const cells = rolling
    ? now
        .map((ch, i) => {
          const old = before[before.length - (now.length - i)];
          return { ch, old, changed: ch !== old && (isDigit(ch) || isDigit(old)) };
        })
        .reverse()
        .map((c) => ({ ...c, r: c.changed ? rank++ : 0 }))
        .reverse()
    : [];
  return (
    <span className="sf-roll">
      <span className="sh-visually-hidden" aria-live={live ? "polite" : undefined} aria-atomic={live ? true : undefined}>
        {value}
      </span>
      <span className="sf-roll__vis" aria-hidden>
        {rolling
          ? cells.map((c, i) =>
              c.changed ? (
                <span
                  key={`${i}-${seq}`}
                  className="sf-roll__cell"
                  data-dir={state.up ? "up" : "down"}
                  style={{ "--r": c.r } as CSSProperties}
                >
                  {c.old !== undefined && <span className="sf-roll__out">{c.old}</span>}
                  <span className="sf-roll__in">{c.ch}</span>
                </span>
              ) : (
                <span key={`${i}-${seq}`} className="sf-roll__ch">
                  {c.ch}
                </span>
              ),
            )
          : value}
      </span>
    </span>
  );
}
