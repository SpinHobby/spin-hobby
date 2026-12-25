import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../features";
import { backgroundOf, setProductBackgrounds, setShopBackground } from "./photo";

const shop = "https://example.test/shop.jpg";
const art = "https://example.test/art.jpg";
const wood = "https://example.test/wood.jpg";
const items = { boxed: art, white: null, wooden: wood };

beforeEach(() => {
  setShopBackground(shop);
  setProductBackgrounds(items, ["boxed"]);
});
afterEach(() => {
  sessionStorage.clear();
  setShopBackground(null);
  setProductBackgrounds({});
});

const shown = () => ["boxed", "white", "wooden", "plain", null].map(backgroundOf);

describe("backgroundOf", () => {
  it("gives a product its own background, and the shop's to the rest", () => {
    expect(shown()).toEqual([art, null, wood, shop, shop]);
  });

  it("puts only box art on the shop background in version b of the box art test", () => {
    sessionStorage.setItem("spinhobby-test-box_art", "b");
    expect(shown()).toEqual([shop, null, wood, shop, shop]);
    sessionStorage.setItem("spinhobby-test-box_art", "a");
    expect(shown()).toEqual([art, null, wood, shop, shop]);
  });

  it("changes nothing against an API that does not say which backgrounds are box art", () => {
    sessionStorage.setItem("spinhobby-test-box_art", "b");
    setProductBackgrounds(items);
    expect(shown()).toEqual([art, null, wood, shop, shop]);
  });

  it("changes nothing with the test's flag off", () => {
    sessionStorage.setItem("spinhobby-test-box_art", "b");
    vi.spyOn(features, "isOn").mockReturnValue(false);
    expect(shown()).toEqual([art, null, wood, shop, shop]);
  });
});
