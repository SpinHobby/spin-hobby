import { describe, expect, it } from "vitest";
import { isSwipe, keepInside, MAX_ZOOM, WHOLE, zoomAbout } from "./photoZoom";

const SCREEN = { width: 400, height: 800 };

describe("zoomAbout", () => {
  it("keeps the spot under the fingers where it is", () => {
    const at = { x: 50, y: -100 };
    const view = zoomAbout(WHOLE, 2, at);
    // the spot 50, -100 from the photo's middle is drawn at x + 50 × zoom
    expect(view.x + at.x * view.zoom).toBe(at.x);
    expect(view.y + at.y * view.zoom).toBe(at.y);
  });

  it("carries that spot along when the fingers move as they spread", () => {
    const view = zoomAbout({ x: 10, y: 0, zoom: 2 }, 3, { x: 30, y: 0 }, { x: 60, y: 20 });
    expect(view).toEqual({ x: 30, y: 20, zoom: 3 });
  });

  it("never goes smaller than whole or past the largest zoom", () => {
    expect(zoomAbout(WHOLE, 0.3, { x: 0, y: 0 }).zoom).toBe(1);
    expect(zoomAbout(WHOLE, 50, { x: 0, y: 0 }).zoom).toBe(MAX_ZOOM);
  });
});

describe("keepInside", () => {
  it("stops a zoomed photo at its edges, and keeps a side that fits in the middle", () => {
    const wide = { width: 380, height: 200 };
    expect(keepInside({ x: 900, y: 50, zoom: 2 }, wide, SCREEN)).toEqual({ x: 180, y: 0, zoom: 2 });
    expect(keepInside({ x: -900, y: 0, zoom: 2 }, wide, SCREEN).x).toBe(-180);
    expect(keepInside({ x: 40, y: 0, zoom: 2 }, wide, SCREEN).x).toBe(40);
  });
});

describe("isSwipe", () => {
  it("takes a long pull or a quick flick, not a nudge", () => {
    expect(isSwipe(120, 2000)).toBe(true);
    expect(isSwipe(40, 60)).toBe(true);
    expect(isSwipe(40, 600)).toBe(false);
    expect(isSwipe(10, 1)).toBe(false);
  });
});
