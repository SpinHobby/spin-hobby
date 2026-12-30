import { afterEach, describe, expect, it, vi } from "vitest";
import * as features from "../features";

const lineWith = async (on: boolean) => {
  vi.resetModules();
  vi.doMock("../features", () => ({ ...features, isOn: () => on }));
  return (await import("./footerLine")).FOOTER_LINE;
};

afterEach(() => {
  vi.doUnmock("../features");
  vi.resetModules();
});

describe("FOOTER_LINE", () => {
  it("stays as on the live site while the flag is off", async () => {
    expect(await lineWith(false)).toBe("Official anime figures, plushies & more. We bring the fun to everyone — since 2022.");
  });

  it("names the range without leading with figures when it is on", async () => {
    expect(await lineWith(true)).toBe(
      "Official anime merch: figures, plushies, cards and more. We bring the fun to everyone — since 2022.",
    );
  });
});
