/**
 * Whether this admin window is the one being used: in view and focused. Screens that look for news on a timer only look then, so tabs left
 * open in the background ask the server nothing (every open admin tab polling every 5-10 seconds ran the shop's database over its free
 * monthly egress in two days, 2026-11-20).
 */
export const inUse = (): boolean => document.visibilityState === "visible" && document.hasFocus();

/**
 * Tells `onChange` when this window comes into use (true) or stops being used (false): once each time, although a browser may report one
 * return as several events. Returns the function that stops it.
 */
export function watchInUse(onChange: (using: boolean) => void): () => void {
  let using = inUse();
  const look = () => {
    if (inUse() === using) return;
    using = !using;
    onChange(using);
  };
  document.addEventListener("visibilitychange", look);
  window.addEventListener("focus", look);
  window.addEventListener("blur", look);
  return () => {
    document.removeEventListener("visibilitychange", look);
    window.removeEventListener("focus", look);
    window.removeEventListener("blur", look);
  };
}
