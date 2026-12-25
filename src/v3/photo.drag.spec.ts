import { describe, expect, it } from "vitest";
import { canDrag, dragFrame, type PhotoFit } from "./photo";

const tall: PhotoFit = { aspect: 0.5, box: null };
const wide: PhotoFit = { aspect: 2, box: null };
const square: PhotoFit = { aspect: 1, box: null };
/** A square file whose picture is the middle half of its width, with white bars beside it. */
const bars: PhotoFit = { aspect: 1, box: { x: 0.25, y: 0, w: 0.5, h: 1 } };
const middle = { x: 50, y: 50, zoom: 1 };

describe("canDrag", () => {
  it("is only the way the picture is longer than its square", () => {
    expect(canDrag(tall)).toEqual({ x: false, y: true });
    expect(canDrag(wide)).toEqual({ x: true, y: false });
    expect(canDrag(bars)).toEqual({ x: false, y: true });
  });

  it("is neither way for a square photo, until it is zoomed", () => {
    expect(canDrag(square)).toEqual({ x: false, y: false });
    expect(canDrag(square, 2)).toEqual({ x: true, y: true });
  });
});

describe("dragFrame", () => {
  it("moves the picture as far as the pointer went", () => {
    // twice as tall as the 400 px square: 400 px are out of sight, so 100 px of drag is a quarter of the way
    expect(dragFrame(tall, middle, 0, -100, 400)).toEqual({ x: 50, y: 75, zoom: 1 });
    expect(dragFrame(wide, middle, 100, 0, 400)).toEqual({ x: 25, y: 50, zoom: 1 });
    expect(dragFrame(bars, middle, 0, -100, 400)).toEqual({ x: 50, y: 75, zoom: 1 });
    expect(dragFrame(square, { ...middle, zoom: 2 }, -100, 100, 400)).toEqual({ x: 75, y: 25, zoom: 2 });
  });

  it("stops at the picture's edge, and stays put on the way with nothing more to show", () => {
    expect(dragFrame(tall, middle, -300, -900, 400)).toEqual({ x: 50, y: 100, zoom: 1 });
    expect(dragFrame(square, middle, 80, 80, 400)).toEqual(middle);
  });
});
