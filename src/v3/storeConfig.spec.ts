import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../lib/api";
import { versionOf } from "../lib/experiments";
import { queryClient } from "../lib/query";
import { storeFormat } from "./format";
import { freeShippingLabel, loadStoreConfig } from "./storeConfig";

vi.mock("../lib/api", () => ({ api: vi.fn() }));

describe("the box art traffic test", () => {
  afterEach(() => {
    queryClient.clear();
    sessionStorage.clear();
  });

  const items = { "item-1": "https://example.test/art.jpg" };
  it.each([
    ["starts when a product shows its box art", { items, boxArt: ["item-1"] }, true],
    ["does not run while no product does", { items, boxArt: [] }, false],
    ["does not run against an API that does not say which do", { items }, false],
  ])("%s", async (_name, backgrounds, runs) => {
    vi.mocked(api).mockImplementation(async (path) => (path === "/product-photos/backgrounds" ? backgrounds : {}));
    expect(await loadStoreConfig()).not.toBeNull();
    expect(versionOf("box_art") !== null).toBe(runs);
  });
});

describe("freeShippingLabel", () => {
  const originalThreshold = storeFormat.freeShippingThresholdCents;
  afterEach(() => {
    storeFormat.freeShippingThresholdCents = originalThreshold;
  });

  it.each([
    [7500, "$75 CAD"],
    [7550, "$75.50 CAD"],
    [150000, "$1,500 CAD"],
  ])("%i cents reads %s", (cents, label) => {
    storeFormat.freeShippingThresholdCents = cents;
    expect(freeShippingLabel()).toBe(label);
  });
});
