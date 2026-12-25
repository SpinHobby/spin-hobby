import { useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { framedPhoto, photoSources, usePhotoFit } from "../photo";
import { isSwipe, keepInside, MAX_ZOOM, WHOLE, zoomAbout, type PhotoView, type Point } from "./photoZoom";

/** How far a double tap zooms in. */
const TAP_ZOOM = 2.5;
/** A finger that moved less than this (CSS pixels) is a tap. */
const TAP_SLOP = 8;
/** Two taps this close in time (ms) and place (CSS pixels) are a double tap. */
const DOUBLE_TAP = { ms: 350, apart: 40 };

/** The widest a photo is drawn, and the height it has: the window less room for the buttons above and the count below (.sf-full__photo).
 *  dvh: a phone's own bars are not part of the window. */
const WIDEST = "min(94vw, 1200px)";
const TALLEST = "(100dvh - 128px)";

interface Gesture {
  fingers: Map<number, Point>;
  /** Where the fingers were, and the photo, when this part of the gesture began (it begins again as a finger lands or lifts). */
  from: Point;
  spread: number;
  start: PhotoView;
  at: number;
  /** More than a tap: the click that follows it is not one. */
  moved: boolean;
  /** Two fingers were down: the one that lifts last does not swipe. */
  pinched: boolean;
  way: "across" | "down" | null;
}

const middle = ([a, b = a]: Point[]): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const spreadOf = ([a, b = a]: Point[]) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * One photo of the enlarged view, whole and at its own shape, with flat bars in its file cropped off (photo.ts measureBars). Pinch or
 * double-tap (double-click) zooms, a zoomed photo is dragged about, and a finger swipes a whole one sideways to another photo or down to
 * close. A click beside the photo is left to the layer around it, which closes.
 */
export function FullPhoto({
  url,
  alt,
  cutout,
  productId,
  onSwipe,
  onClose,
}: {
  url: string;
  alt: string;
  cutout: boolean;
  productId?: string;
  /** Another photo: 1 the next, -1 the one before. Left out when this is the only one. */
  onSwipe?: (by: 1 | -1) => void;
  onClose: () => void;
}) {
  const fit = usePhotoFit(cutout ? null : url);
  const photo = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(WHOLE);
  // the same, for events that arrive before the next render
  const live = useRef(WHOLE);
  const [held, setHeld] = useState(false);
  // once zoomed, the largest copy is wanted and kept
  const [closeUp, setCloseUp] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef<(Point & { at: number }) | null>(null);

  const show = (next: PhotoView) => {
    live.current = next;
    setView(next);
    if (next.zoom > 1) setCloseUp(true);
  };
  const pointOf = (e: PointerEvent<HTMLElement> | MouseEvent<HTMLElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  const inside = (next: PhotoView, screen: HTMLElement) =>
    keepInside(
      next,
      { width: photo.current?.offsetWidth ?? 0, height: photo.current?.offsetHeight ?? 0 },
      { width: screen.clientWidth, height: screen.clientHeight },
    );
  const beginPart = (g: Gesture, at: number) => {
    const points = [...g.fingers.values()];
    g.from = middle(points);
    g.spread = spreadOf(points);
    g.start = live.current;
    g.at = at;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const g = gesture.current?.fingers.size
      ? gesture.current
      : { fingers: new Map(), from: WHOLE, spread: 0, start: WHOLE, at: 0, moved: false, pinched: false, way: null };
    gesture.current = g;
    g.fingers.set(e.pointerId, pointOf(e));
    g.pinched ||= g.fingers.size > 1;
    beginPart(g, e.timeStamp);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g?.fingers.has(e.pointerId)) return;
    g.fingers.set(e.pointerId, pointOf(e));
    const points = [...g.fingers.values()];
    const to = middle(points);
    const dx = to.x - g.from.x;
    const dy = to.y - g.from.y;
    if (!g.moved) {
      if (points.length === 1 && Math.hypot(dx, dy) < TAP_SLOP) return;
      g.moved = true;
      setHeld(true);
      // a finger is followed wherever it goes by itself; a mouse has to be held on to
      if (e.pointerType === "mouse") e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (points.length > 1) {
      show(inside(zoomAbout(g.start, (g.start.zoom * spreadOf(points)) / Math.max(1, g.spread), g.from, to), e.currentTarget));
    } else if (g.start.zoom > 1) {
      show(inside({ ...g.start, x: g.start.x + dx, y: g.start.y + dy }, e.currentTarget));
    } else if (!g.pinched && e.pointerType !== "mouse") {
      g.way ??= Math.abs(dx) > Math.abs(dy) ? "across" : "down";
      show({ x: g.way === "across" && onSwipe ? dx : 0, y: g.way === "down" ? Math.max(0, dy) : 0, zoom: 1 });
    }
  };
  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g?.fingers.delete(e.pointerId)) return;
    if (g.fingers.size) return beginPart(g, e.timeStamp);
    setHeld(false);
    if (live.current.zoom > 1) return;
    const { x, y } = live.current;
    show(WHOLE);
    if (e.type === "pointercancel" || !g.way) return;
    if (!isSwipe(Math.max(Math.abs(x), y), e.timeStamp - g.at)) return;
    if (g.way === "down") onClose();
    else onSwipe?.(x < 0 ? 1 : -1);
  };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (gesture.current?.moved) return e.stopPropagation();
    if (!(e.target instanceof Node && photo.current?.contains(e.target))) return;
    e.stopPropagation();
    const at = pointOf(e);
    const last = lastTap.current;
    if (last && e.timeStamp - last.at < DOUBLE_TAP.ms && Math.hypot(at.x - last.x, at.y - last.y) < DOUBLE_TAP.apart) {
      lastTap.current = null;
      show(live.current.zoom > 1 ? WHOLE : inside(zoomAbout(WHOLE, TAP_ZOOM, at), e.currentTarget));
    } else {
      lastTap.current = { ...at, at: e.timeStamp };
    }
  };

  const box = fit?.box ?? { x: 0, y: 0, w: 1, h: 1 };
  const shape = fit && (fit.aspect * box.w) / box.h;
  const width = shape ? `min(${WIDEST}, calc(${TALLEST} * ${shape}))` : WIDEST;
  const base = framedPhoto(url, 1600, cutout, undefined, productId);
  return (
    <div
      className="sf-full"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClick={onClick}
    >
      <div
        ref={photo}
        className={`sf-full__photo ${shape ? "is-fitted" : ""} ${held ? "is-held" : ""} ${view.zoom > 1 ? "is-zoomed" : ""}`}
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
          ...(shape ? { width, aspectRatio: shape } : {}),
        }}
      >
        <img
          {...base}
          {...photoSources(url, width, (closeUp ? MAX_ZOOM : 1) / box.w)}
          // a cut-out stays the plain picture over its background, as in the square it was opened from (the blended copy has one size)
          ref={cutout ? undefined : base.ref}
          style={{ ...base.style, ...(shape ? cropTo(box) : {}) }}
          alt={alt}
          draggable={false}
        />
      </div>
    </div>
  );
}

/** Places a photo's file so that `box`, the picture inside it (fractions of the file), fills the element around it. */
function cropTo(box: { x: number; y: number; w: number; h: number }): CSSProperties {
  const percent = (n: number) => `${n * 100}%`;
  return { width: percent(1 / box.w), height: percent(1 / box.h), left: percent(-box.x / box.w), top: percent(-box.y / box.h) };
}
