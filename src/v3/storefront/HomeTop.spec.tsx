import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import type { BannerAd } from "../../components/shop/adRules";
import { useBannerOnTop, useCloverShown } from "./bannerPlace";
import { ShopBody } from "./HomeTop";
import type { LayoutSection } from "./layout";

let computer = true;
let resized: () => void;
beforeEach(() => {
  computer = true;
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return computer;
    },
    addEventListener: (_: string, changed: () => void) => (resized = changed),
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.shopTheme;
});

const sections = (...ids: [LayoutSection, boolean][]) => ids.map(([id, visible]) => ({ id, visible }));
const first = sections(["hero", true], ["trust", true], ["shop", true]);
const slides = [{}] as BannerAd[];
const onTop = (...args: Parameters<typeof useBannerOnTop>) => renderHook(() => useBannerOnTop(...args)).result.current;

describe("the banner above the category panel", () => {
  it("only as the first block the owner shows", () => {
    expect(onTop(first, slides)).toBe(true);
    expect(onTop(sections(["trust", false], ["hero", true], ["shop", true]), slides)).toBe(true);
    expect(onTop(sections(["trust", true], ["hero", true], ["shop", true]), slides)).toBe(false);
    expect(onTop(sections(["hero", false], ["trust", true], ["shop", true]), slides)).toBe(false);
  });

  it("holds its place until the slides are known, and has none without slides", () => {
    expect(onTop(first, undefined)).toBe(true);
    expect(onTop(first, [])).toBe(false);
  });

  it("only where the panel is beside the products, also after the window changes", () => {
    const { result } = renderHook(() => useBannerOnTop(first, slides));
    expect(result.current).toBe(true);
    computer = false;
    act(() => resized());
    expect(result.current).toBe(false);
  });

  it("not while the flag is off", () => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    expect(onTop(first, slides)).toBe(false);
  });
});

describe("ShopBody", () => {
  it("has the banner in the page's one main part, and keeps the panel when the banner goes", () => {
    const page = (top: boolean) => (
      <ShopBody top={top && <h1>Banner</h1>}>
        <aside>Panel</aside>
      </ShopBody>
    );
    const { rerender } = render(page(true));
    expect(screen.getByRole("main").contains(screen.getByRole("heading"))).toBe(true);
    const panel = screen.getByText("Panel");
    rerender(page(false));
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("Panel")).toBe(panel);
  });

  it("is only the row of panel and products while the flag is off", () => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    const { container } = render(<ShopBody top={null}>Shop</ShopBody>);
    expect(container.innerHTML).toBe('<div class="sf-wrap sf-body">Shop</div>');
  });
});

describe("useCloverShown", () => {
  it("follows the theme on the page", async () => {
    const { result } = renderHook(() => useCloverShown());
    expect(result.current).toBe(false);
    await act(async () => {
      document.documentElement.dataset.shopTheme = "clover";
    });
    expect(result.current).toBe(true);
  });
});
