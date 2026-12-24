import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBlended } from "../blend/blend";
import { adminResized } from "../photo";
import { BackgroundPreview } from "./Backgrounds";

vi.mock("../blend/blend", () => ({ blendInto: vi.fn(), useBlended: vi.fn() }));

const STORAGE = "https://zmlltsytckexrmybvnof.supabase.co/storage/v1/object/public/product-images";
const CUTOUT = `${STORAGE}/imports/2026-12/cutout.png`;
const ROOM = { id: "b1", name: "Room", imageUrl: `${STORAGE}/backgrounds/2026-12/room.webp`, isDefault: true };

/** The pictures made without being put on the page: how the preview learns that a background does not load. */
let probes: { src: string; onerror: (() => void) | null }[] = [];
beforeEach(() => {
  probes = [];
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      onerror = null;
      constructor() {
        probes.push(this);
      }
    },
  );
  vi.mocked(useBlended).mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (cutoutUrl: string | null = CUTOUT) => {
  render(
    <BackgroundPreview
      cutoutUrl={cutoutUrl}
      background={ROOM}
      fallbackUrl={`${STORAGE}/imports/2026-12/white.jpg`}
      width={192}
      alt="Figure"
    />,
  );
  return screen.queryByRole("img", { name: "Figure, on Room" })!;
};
const lastBlend = () => vi.mocked(useBlended).mock.lastCall!;

describe("BackgroundPreview", () => {
  it("shows and blends shrunk copies of the cut-out and the background", () => {
    const box = show();
    expect(box.querySelector("img")!.getAttribute("src")).toBe(adminResized(CUTOUT, 192));
    expect(box.style.backgroundImage).toContain(adminResized(ROOM.imageUrl, 960));
    expect(lastBlend()).toEqual([adminResized(CUTOUT, 192), adminResized(ROOM.imageUrl, 960), 192, "pad"]);
  });

  it("goes back to the original cut-out when its copy does not load", () => {
    const box = show();
    fireEvent.error(box.querySelector("img")!);
    expect(box.querySelector("img")!.getAttribute("src")).toBe(CUTOUT);
    expect(lastBlend()[0]).toBe(CUTOUT);
    fireEvent.error(box.querySelector("img")!);
    expect(box.querySelector("img")!.getAttribute("src")).toBe(CUTOUT);
  });

  it("goes back to the original background when its copy does not load", () => {
    const box = show();
    act(() => probes[0].onerror!());
    expect(box.style.backgroundImage).toContain(ROOM.imageUrl);
    expect(box.style.backgroundImage).not.toContain("/.netlify/images");
    expect(lastBlend()[1]).toBe(ROOM.imageUrl);
  });

  it("shows a shrunk copy of the finished photo, and loads no background, when there is no cut-out", () => {
    show(null);
    expect(screen.getByRole("img", { name: "Figure" }).getAttribute("src")).toBe(adminResized(`${STORAGE}/imports/2026-12/white.jpg`, 192));
    expect(probes).toEqual([]);
  });
});
