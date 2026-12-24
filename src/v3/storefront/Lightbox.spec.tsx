import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { Lightbox } from "./Lightbox";

const SQUARE = "https://items-images-production.s3.us-west-2.amazonaws.com/files";
const PHOTOS = [`${SQUARE}/a.jpg`, `${SQUARE}/b.jpg`, `${SQUARE}/c.jpg`];

function Opened({ images, cutouts, onClose }: { images: string[]; cutouts?: string[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  return (
    <Lightbox
      images={images}
      cutouts={cutouts}
      index={i}
      name="Rem Figure"
      onIndex={(n) => setI((n + images.length) % images.length)}
      onClose={onClose}
    />
  );
}
function open(images = PHOTOS, cutouts?: string[]) {
  const onClose = vi.fn();
  render(<Opened images={images} cutouts={cutouts} onClose={onClose} />);
  return onClose;
}

const img = () => screen.getByRole("img");
const holder = () => img().parentElement!;
const showing = () => img().getAttribute("alt");

/** One event of a finger, at a time of its own (jsdom's events carry neither a pointer nor a clock that can be set). */
function finger(type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel", x: number, y: number, at: number, id = 1) {
  const event = createEvent[type](img(), { clientX: x, clientY: y, button: 0 });
  Object.defineProperties(event, { pointerId: { value: id }, pointerType: { value: "touch" }, timeStamp: { value: 1000 + at } });
  fireEvent(img(), event);
}
function swipe(dx: number, dy: number, ms = 100, end: "pointerUp" | "pointerCancel" = "pointerUp") {
  finger("pointerDown", 200, 400, 0);
  finger("pointerMove", 200 + dx / 2, 400 + dy / 2, ms / 2);
  finger("pointerMove", 200 + dx, 400 + dy, ms);
  finger(end, 200 + dx, 400 + dy, ms);
}
function tap(at: number, x = 200, y = 400) {
  const event = createEvent.click(img(), { clientX: x, clientY: y });
  Object.defineProperty(event, "timeStamp", { value: at });
  fireEvent(img(), event);
}
function doubleTap(at = 1000) {
  tap(at);
  tap(at + 150);
}
const zoom = () => Number(holder().style.transform.match(/scale\((.*)\)/)?.[1]);

beforeEach(() => {
  // jsdom lays nothing out: the photo is 380 × 600 on a screen of 400 × 800
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(380);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 800));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(cleanup);

describe("the full photo view", () => {
  it("moves with the arrow keys and buttons, and closes with Escape, the Close button or a click beside the photo", () => {
    const onClose = open();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(showing()).toBe("Rem Figure, photo 2 of 3");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.click(screen.getByRole("button", { name: "Previous photo" }));
    expect(showing()).toBe("Rem Figure, photo 3 of 3");

    fireEvent.click(img());
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    onClose.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
    onClose.mockClear();
    fireEvent.click(holder().parentElement!);
    expect(onClose).toHaveBeenCalled();
  });

  it("changes photo with a sideways swipe", () => {
    const onClose = open();
    swipe(-120, 10);
    expect(showing()).toBe("Rem Figure, photo 2 of 3");
    swipe(120, 10);
    expect(showing()).toBe("Rem Figure, photo 1 of 3");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes with a swipe down, not with one up", () => {
    const onClose = open();
    swipe(5, -200);
    expect(onClose).not.toHaveBeenCalled();
    swipe(5, 200);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("puts the photo back after a small slow move, or a swipe the browser took over", () => {
    const onClose = open();
    swipe(-40, 0, 900);
    swipe(-200, 0, 100, "pointerCancel");
    swipe(0, 200, 100, "pointerCancel");
    expect(showing()).toBe("Rem Figure, photo 1 of 3");
    expect(holder().style.transform).toBe("translate(0px, 0px) scale(1)");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not close when a swipe that began on the photo ends in a click", () => {
    const onClose = open();
    swipe(-40, 0, 900);
    fireEvent.click(holder().parentElement!);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not swipe sideways when there is one photo", () => {
    open([PHOTOS[0]]);
    finger("pointerDown", 200, 400, 0);
    finger("pointerMove", 80, 400, 50);
    expect(holder().style.transform).toBe("translate(0px, 0px) scale(1)");
    finger("pointerUp", 80, 400, 60);
    expect(showing()).toBe("Rem Figure, photo 1 of 1");
  });

  it("zooms in and out with a double tap, and asks for a larger copy once zoomed", () => {
    open();
    const before = img().getAttribute("sizes");
    tap(1000);
    tap(2000);
    expect(zoom()).toBe(1);
    doubleTap(4000);
    expect(zoom()).toBe(2.5);
    expect(img().getAttribute("sizes")).not.toBe(before);
    expect(img().getAttribute("sizes")).toContain("* 4");
    doubleTap(6000);
    expect(holder().style.transform).toBe("translate(0px, 0px) scale(1)");
  });

  it("moves a zoomed photo with one finger, up to its edge, instead of changing or closing it", () => {
    const onClose = open();
    doubleTap();
    swipe(-100, 50);
    expect(holder().style.transform).toBe("translate(-100px, 50px) scale(2.5)");
    swipe(-3000, 3000);
    expect(holder().style.transform).toBe("translate(-275px, 350px) scale(2.5)");
    expect(showing()).toBe("Rem Figure, photo 1 of 3");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("zooms with two fingers, and the last one lifted does not swipe", () => {
    const onClose = open();
    finger("pointerDown", 150, 400, 0, 1);
    finger("pointerDown", 250, 400, 10, 2);
    finger("pointerMove", 100, 400, 50, 1);
    finger("pointerMove", 300, 400, 60, 2);
    expect(zoom()).toBe(2);
    finger("pointerMove", 150, 400, 70, 1);
    finger("pointerMove", 250, 400, 80, 2);
    expect(zoom()).toBe(1);
    finger("pointerUp", 250, 400, 90, 2);
    finger("pointerMove", 20, 400, 120, 1);
    finger("pointerUp", 20, 400, 130, 1);
    expect(showing()).toBe("Rem Figure, photo 1 of 3");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows the next photo whole after a zoomed one", () => {
    open();
    doubleTap();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(zoom()).toBe(1);
  });

  it("crops the bars in a photo's file, and leaves a photo without bars whole", () => {
    // 200 × 200 as the shop measures it: white, with a dark picture from x = 50 to 150
    const px = new Uint8ClampedArray(200 * 200 * 4).fill(255);
    for (let y = 0; y < 200; y++) for (let x = 50; x < 150; x++) px.fill(20, (y * 200 + x) * 4, (y * 200 + x) * 4 + 3);
    const canvas = { drawImage: vi.fn(), getImageData: () => ({ data: px }) } as unknown as CanvasRenderingContext2D;
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValueOnce(canvas);
    open([`${SQUARE}/bars.jpg`, `${SQUARE}/tall.jpg`]);
    const arrive = (width: number, height: number) => {
      Object.defineProperties(img(), {
        naturalWidth: { value: width, configurable: true },
        naturalHeight: { value: height, configurable: true },
      });
      fireEvent.load(img());
    };
    arrive(800, 800);
    // one measured pixel further in on each cut side, so no line of the bar is left
    expect(img().getAttribute("sizes")).toContain(`(100dvh - 128px) * ${98 / 200})`);
    expect(parseFloat(img().style.width)).toBeCloseTo((200 / 98) * 100);
    expect(parseFloat(img().style.left)).toBeCloseTo((-51 / 98) * 100);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    arrive(500, 1000);
    expect(img().getAttribute("sizes")).toContain("(100dvh - 128px) * 0.5)");
    expect(img().style.width).toBe("100%");
    expect(parseFloat(img().style.left)).toBe(0);
  });

  it("shows a cut-out over its background, whole", () => {
    open([PHOTOS[0]], [PHOTOS[0]]);
    expect(img().style.background).not.toBe("");
    expect(holder().className).not.toContain("is-fitted");
  });
});

describe("with the flag off", () => {
  it("shows the plain enlarged photo: no gestures", () => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    const onClose = open();
    expect(holder()).toBe(screen.getByRole("dialog"));
    swipe(-200, 0);
    swipe(0, 200);
    expect(showing()).toBe("Rem Figure, photo 1 of 3");
    expect(onClose).not.toHaveBeenCalled();
  });
});
