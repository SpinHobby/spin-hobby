import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { usePhoneHeader } from "./headerTuck";

let phone = true;
let resized: () => void;
beforeEach(() => {
  phone = true;
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return phone;
    },
    addEventListener: (_: string, changed: () => void) => (resized = changed),
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const flag = (on: boolean) => vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "phoneHeader" && on);

describe("usePhoneHeader", () => {
  it("is on at phone width only, also after the window changes", () => {
    flag(true);
    const { result } = renderHook(() => usePhoneHeader());
    expect(result.current).toBe(true);
    phone = false;
    act(() => resized());
    expect(result.current).toBe(false);
  });

  it("is never on while the flag is off", () => {
    flag(false);
    expect(renderHook(() => usePhoneHeader()).result.current).toBe(false);
  });
});
