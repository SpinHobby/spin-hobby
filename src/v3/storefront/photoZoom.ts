/** Where the full photo sits: how far its middle is from the screen's middle (CSS pixels), and how many times larger than whole it shows. */
export interface PhotoView {
  x: number;
  y: number;
  zoom: number;
}
/** A point on the screen, measured from its middle. */
export interface Point {
  x: number;
  y: number;
}
interface Size {
  width: number;
  height: number;
}

/** The whole photo, in the middle of the screen. */
export const WHOLE: PhotoView = { x: 0, y: 0, zoom: 1 };
export const MAX_ZOOM = 4;

/** `view` zoomed to `zoom`, with the spot of the photo that was under `from` now under `to` (a pinch moves as well as spreads). */
export function zoomAbout(view: PhotoView, zoom: number, from: Point, to: Point = from): PhotoView {
  const next = Math.min(MAX_ZOOM, Math.max(1, zoom));
  const by = next / view.zoom;
  return { x: to.x - (from.x - view.x) * by, y: to.y - (from.y - view.y) * by, zoom: next };
}

/** `view` moved back so that no edge of a photo larger than the screen comes inside it; a side that fits stays in the middle. */
export function keepInside(view: PhotoView, photo: Size, screen: Size): PhotoView {
  const hold = (at: number, size: number, room: number) => {
    const most = Math.max(0, (size * view.zoom - room) / 2);
    return Math.min(most, Math.max(-most, at));
  };
  return { ...view, x: hold(view.x, photo.width, screen.width), y: hold(view.y, photo.height, screen.height) };
}

/** Whether a finger that moved `distance` pixels in `ms` milliseconds meant it: a long enough pull, or a short quick flick. */
export const isSwipe = (distance: number, ms: number) => distance >= 80 || (distance >= 24 && distance / Math.max(1, ms) >= 0.4);
