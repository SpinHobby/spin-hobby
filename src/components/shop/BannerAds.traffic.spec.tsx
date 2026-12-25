import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import type { BannerAd } from "./adRules";
import { BannerAds } from "./BannerAds";

const ads: BannerAd[] = ["One", "Two", "Three"].map((headline) => ({
  id: headline,
  headline,
  subheading: null,
  image_url: null,
  link_url: null,
  backdrop: "products",
  products: [],
}));
const showing = () => screen.getByRole("heading", { level: 2 }).textContent;
const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

/** The banner in a tab with this version of the banner test. */
function open(version: "a" | "b", ...on: string[]) {
  vi.spyOn(features, "isOn").mockImplementation((feature) => on.includes(feature));
  sessionStorage.setItem("spinhobby-test-banner_rotation", version);
  render(<BannerAds ads={ads} currency="CAD" />);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  sessionStorage.clear();
});

describe("the banner traffic test", () => {
  it.each([[["testBannerRotation"]], [["testBannerRotation", "livelyMotion"]]])("never moves by itself in version b, with %j on", (on) => {
    open("b", ...on);
    wait(60_000);
    expect(showing()).toBe("One");
    expect(screen.queryByRole("button", { name: /^(Pause|Play)/ })).toBeNull();
  });

  it("still moves by its arrows and dots in version b, and stays where it was put", () => {
    open("b", "testBannerRotation");
    press("Next announcement");
    expect(showing()).toBe("Two");
    press("Previous announcement");
    expect(showing()).toBe("One");
    press(/^Announcement 3 of 3/);
    wait(60_000);
    expect(showing()).toBe("Three");
  });

  it.each(["livelyMotion", "cloverTheme"])("still changes by a swipe in version b, and stays there (%s)", (on) => {
    open("b", "testBannerRotation", on);
    const banner = screen.getByRole("group", { name: "Announcements" });
    const finger = { pointerType: "touch", isPrimary: true, clientY: 100 };
    fireEvent.pointerDown(banner, { clientX: 200, ...finger });
    fireEvent.pointerUp(banner, { clientX: 100, ...finger });
    expect(showing()).toBe("Two");
    wait(60_000);
    expect(showing()).toBe("Two");
    expect(screen.queryByRole("button", { name: /^(Pause|Play)/ })).toBeNull();
  });

  it("moves by itself in version a, and can be paused", () => {
    open("a", "testBannerRotation");
    wait(7000);
    expect(showing()).toBe("Two");
    press("Pause announcements");
    wait(60_000);
    expect(showing()).toBe("Two");
  });

  it("moves by itself with the flag off, whatever version the tab kept", () => {
    open("b");
    wait(7000);
    expect(showing()).toBe("Two");
  });
});
