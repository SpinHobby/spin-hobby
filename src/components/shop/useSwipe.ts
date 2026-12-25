import { useRef, type MouseEvent, type PointerEvent } from "react";

/** How far a finger goes sideways before it counts as a swipe, in px. */
const FAR_ENOUGH = 40;

/**
 * A sideways swipe with one finger: `onSwipe` hears 1 (to the left, so the next one) or -1 (to the right, the one before), once, when
 * the finger lifts. A mostly vertical drag is the page scrolling and is left alone; the element needs `touch-action: pan-y pinch-zoom`
 * so the browser leaves the sideways ones to it. The swipe never opens the link it started or ended on.
 */
export function useSwipe(onSwipe: (step: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  return {
    onPointerDown: (e: PointerEvent) => {
      swiped.current = false;
      // a second finger is a pinch
      from.current = e.pointerType === "touch" && e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
    },
    onPointerUp: (e: PointerEvent) => {
      const start = from.current;
      from.current = null;
      if (!start) return;
      const dx = e.clientX - start.x;
      if (Math.abs(dx) < FAR_ENOUGH || Math.abs(dx) <= Math.abs(e.clientY - start.y)) return;
      swiped.current = true;
      onSwipe(dx < 0 ? 1 : -1);
    },
    onPointerCancel: () => {
      from.current = null;
    },
    onClickCapture: (e: MouseEvent) => {
      // detail 0 is the keyboard: always a press of its own
      if (!swiped.current || e.detail === 0) return;
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
