import { flushSync } from "react-dom";
import type { LayoutSection } from "./layout";

// Flag "lazyRows": what the home page's waiting blocks share (LazyBlock.tsx explains them).

/** The last height each block had, by block and window width (a block is taller on a phone than on a wide window). */
export const seen = new Map<string, number>();
export const keyOf = (id: LayoutSection) => `${id}@${typeof window === "undefined" ? 0 : window.innerWidth}`;

export const waiting = new Set<() => void>();
let allShown = false;
/** Whether revealLazyBlocks() has run: a block drawn after it does not wait. */
export const isAllShown = () => allShown;

/** Shows every waiting block at once, before something that needs the whole page laid out (a jump to a place far down, the keyboard). */
export function revealLazyBlocks() {
  allShown = true;
  if (waiting.size) flushSync(() => [...waiting].forEach((show) => show()));
}

let listening = false;
/** Shows every block on the first Tab, Ctrl/Cmd+F or print. */
export function listenOnce() {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Tab" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")) revealLazyBlocks();
    },
    true,
  );
  window.addEventListener("beforeprint", revealLazyBlocks);
}

export const findable = typeof document !== "undefined" && "onbeforematch" in document.documentElement;
