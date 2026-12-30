import { useState } from "react";
import { isOn } from "../../features";
import type { CartLine } from "./data";

interface Arrival {
  ids: string[];
  fresh: string[];
  over: boolean;
  threshold: number;
  unlocked: boolean;
  open: boolean;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * What changed in the cart since the shopper last looked at the drawer (flag "livelyMotion"; kept here, in the storefront, because the
 * drawer only exists while it is open). `fresh` is the lines that came in (only they rise when the drawer shows them; it empties when the
 * drawer closes). `unlocked` is true from the moment the subtotal crosses the free-shipping line upward until the drawer has played it
 * (`played()`); crossing downward, or a quantity change that stays above the line, never sets it. The first showing never counts.
 */
export function useCartArrival(lines: CartLine[], subtotal: number, threshold: number, drawerOpen: boolean) {
  const on = isOn("livelyMotion"); // flag off: nothing is tracked and nothing re-renders
  const ids = lines.map((l) => l.variationId);
  const over = threshold > 0 && subtotal >= threshold;
  const [state, setState] = useState<Arrival>({ ids, fresh: [], over, threshold, unlocked: false, open: drawerOpen });
  const next: Arrival = {
    ids,
    fresh:
      state.open && !drawerOpen ? [] : [...state.fresh.filter((id) => ids.includes(id)), ...ids.filter((id) => !state.ids.includes(id))],
    over,
    threshold,
    // a change of the line itself (the shop's settings arriving) is not the shopper crossing it
    unlocked: over ? state.unlocked || (!state.over && state.threshold === threshold) : false,
    open: drawerOpen,
  };
  if (
    on &&
    (!same(next.ids, state.ids) ||
      !same(next.fresh, state.fresh) ||
      next.over !== state.over ||
      next.threshold !== state.threshold ||
      next.unlocked !== state.unlocked ||
      next.open !== state.open)
  ) {
    setState(next);
  }
  const played = () => setState((s) => (s.unlocked ? { ...s, unlocked: false } : s));
  return { fresh: on ? state.fresh : [], unlocked: on && state.unlocked, played };
}
