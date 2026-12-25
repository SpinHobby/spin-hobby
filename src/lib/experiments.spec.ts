import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../features";
import { joinTest, testsJoined, versionOf } from "./experiments";

const switchOn = (...on: string[]) => vi.spyOn(features, "isOn").mockImplementation((feature) => on.includes(feature));

beforeEach(() => {
  sessionStorage.clear();
  switchOn("testBoxArt", "testBannerRotation");
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("traffic tests", () => {
  it("gives about half of 1,000 tabs each version", () => {
    let b = 0;
    for (let tab = 0; tab < 1000; tab++) {
      sessionStorage.clear();
      joinTest("box_art");
      if (versionOf("box_art") === "b") b++;
    }
    // wide enough that chance alone does not fail it in the shop's lifetime
    expect(b).toBeGreaterThan(400);
    expect(b).toBeLessThan(600);
  });

  it("keeps a tab's version when it is asked to join again", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.9);
    joinTest("box_art");
    random.mockReturnValue(0.1);
    joinTest("box_art");
    expect(versionOf("box_art")).toBe("b");
    joinTest("banner_rotation");
    expect(testsJoined()).toEqual({ box_art: "b", banner_rotation: "a" });
  });

  it("has no version before the tab joins, or when what is kept is not one", () => {
    expect(versionOf("box_art")).toBeNull();
    expect(testsJoined()).toBeUndefined();
    sessionStorage.setItem("spinhobby-test-box_art", "c");
    expect(versionOf("box_art")).toBeNull();
    joinTest("box_art");
    expect(versionOf("box_art")).toMatch(/^[ab]$/);
  });

  it("does nothing with its flag off, also for a tab that joined before", () => {
    joinTest("box_art");
    switchOn("testBannerRotation");
    expect(versionOf("box_art")).toBeNull();
    expect(testsJoined()).toBeUndefined();
    sessionStorage.clear();
    joinTest("box_art");
    expect(sessionStorage.length).toBe(0);
  });

  it.each([{ doNotTrack: "1" }, { globalPrivacyControl: true }])("leaves out a browser that asks not to be tracked: %j", (asks) => {
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), asks));
    joinTest("box_art");
    expect(sessionStorage.length).toBe(0);
    expect(versionOf("box_art")).toBeNull();
  });

  it("leaves out Admin", () => {
    joinTest("box_art");
    window.history.replaceState(null, "", "/admin");
    expect(versionOf("box_art")).toBeNull();
    joinTest("banner_rotation");
    expect(sessionStorage.length).toBe(1);
  });

  it("leaves out a tab that cannot keep its version", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("sessionStorage", { getItem: blocked, setItem: blocked });
    joinTest("box_art");
    expect(versionOf("box_art")).toBeNull();
  });
});
