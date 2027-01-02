import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdHash, holding, holdPlace } from "./placeHold";

const WINDOW = 800;

// jsdom lays nothing out: a page `height` px tall with the held block `top` px down it, a window scrolled to `y`, and frames run by hand
let page: { height: number; top: number };
let y: number;
let frames: FrameRequestCallback[];
let release: () => void;

/** The window ends up at `to`, and the browser tells the page (as it does before the next frame). */
function scrolledTo(to: number) {
  y = to;
  window.dispatchEvent(new Event("scroll"));
}
function frame() {
  for (const run of frames.splice(0)) run(performance.now());
}
const isHeld = () => frames.length > 0;

beforeEach(() => {
  page = { height: 5000, top: 2000 };
  y = 0;
  frames = [];
  document.body.innerHTML = `<main><section id="events"></section></main>`;
  const block = document.getElementById("events")!;
  vi.spyOn(block, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, page.top - y, 1000, 300));
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockImplementation(() => page.height);
  vi.stubGlobal("innerHeight", WINDOW);
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
  vi.spyOn(window, "scrollTo").mockImplementation(((to: ScrollToOptions) => (y = to.top!)) as typeof window.scrollTo);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  release = holdHash("events");
});
afterEach(() => {
  release();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("a held place", () => {
  it("lands on the place, and follows it when rows arrive above", () => {
    expect(y).toBe(2000);

    page = { height: 5600, top: 2600 };
    frame();

    expect(y).toBe(2600);
    expect(isHeld()).toBe(true);
  });

  describe("as time passes", () => {
    let now: number;
    beforeEach(() => {
      now = 1000;
      vi.spyOn(performance, "now").mockImplementation(() => now);
      release = holdHash("events");
    });
    const after = (ms: number) => {
      now += ms;
      frame();
    };

    it("is let go once the page has been still for a moment", () => {
      after(1300);
      expect(isHeld()).toBe(false);
    });

    it("is held while part of the page is still loading, and follows what then arrives", () => {
      document.querySelector("main")!.insertAdjacentHTML("afterbegin", '<div aria-busy="true"></div>');
      after(1300);
      after(1300);
      expect(isHeld()).toBe(true);

      document.querySelector("[aria-busy]")!.remove();
      page = { height: 5600, top: 2600 };
      after(100);
      expect(y).toBe(2600);
      after(1300);
      expect(isHeld()).toBe(false);
    });

    it("is let go in the end, even if something never finishes loading", () => {
      document.querySelector("main")!.insertAdjacentHTML("afterbegin", '<div aria-busy="true"></div>');
      after(8100);
      expect(isHeld()).toBe(false);
    });
  });

  it("is known to be over once the visitor touches the page", () => {
    expect(holding()).toBe(true);
    window.dispatchEvent(new Event("touchstart"));
    expect(holding()).toBe(false);
  });

  it("lets go of a scroll no key, wheel or touch caused, while the page keeps its height", () => {
    scrolledTo(1700);

    expect(isHeld()).toBe(false);
  });

  it.each([
    ["up, rows arriving below", { height: 5600, top: 2000 }, 1700],
    ["down, rows arriving below", { height: 5600, top: 2000 }, 2300],
    ["up, rows arriving above", { height: 5600, top: 2600 }, 1700],
    ["down past the place, rows arriving above", { height: 5600, top: 2600 }, 2900],
    ["up, the page getting shorter", { height: 4600, top: 2000 }, 1700],
  ])("lets go of such a scroll in a frame where the height changed too (%s)", (_, next, to) => {
    page = next;
    scrolledTo(to);

    expect(isHeld()).toBe(false);
    frame();
    expect(y).toBe(to);
  });

  it.each([
    ["by as much as the place moved", { height: 5600, top: 2600 }, 2600],
    ["by less, some rows arriving between what it kept and the place", { height: 5600, top: 2600 }, 2250],
    ["a little further, the place still rising into view", { height: 5600, top: 2592 }, 2600],
    ["up, rows above going away", { height: 4600, top: 1600 }, 1600],
    ["to the end of a page now too short", { height: 2500, top: 2000 }, 1700],
  ])("holds on when the browser moves the window as the page changes (%s)", (_, next, to) => {
    page = next;
    scrolledTo(to);
    frame();

    expect(isHeld()).toBe(true);
    expect(y).toBe(Math.min(next.top, next.height - WINDOW));
  });

  it("holds on when what it held was drawn anew, until a scroll while the page keeps its height", () => {
    const old = document.getElementById("events")!;
    const drawnAnew = old.cloneNode() as Element;
    vi.spyOn(drawnAnew, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, page.top - y, 1000, 300));
    vi.mocked(old.getBoundingClientRect).mockReturnValue(new DOMRect());
    old.replaceWith(drawnAnew);

    page = { height: 5600, top: 2600 };
    scrolledTo(2300);
    expect(isHeld()).toBe(true);

    frame();
    scrolledTo(2300);
    expect(isHeld()).toBe(false);
  });

  it("with nothing to find again, holds the old scroll while the page grows", () => {
    release = holdPlace({ y: 3000 });

    page = { height: 5600, top: 2600 };
    scrolledTo(3300);
    expect(isHeld()).toBe(true);

    frame();
    expect(y).toBe(3000);
  });
});
