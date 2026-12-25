import { describe, expect, it } from "vitest";
import { estimateRequest, NO_PLACE, placeProblem, provinceOf, regionChoices, type ShippingPlace } from "./shippingPlace";

const canada = (postalCode: string, province = ""): ShippingPlace => ({ country: "CA", province, postalCode });
const us = (postalCode: string, province = ""): ShippingPlace => ({ country: "US", province, postalCode });

describe("the province of a shipping estimate", () => {
  it.each([
    ["T2P 1J9", "AB"],
    ["m5h2n2", "ON"],
    ["H2X 1Y4", "QC"],
    ["Y1A 1A1", "YT"],
  ])("comes from the postal code %s", (postalCode, province) => {
    expect(provinceOf(canada(postalCode))).toBe(province);
    expect(regionChoices(canada(postalCode))).toEqual([]);
    expect(placeProblem(canada(postalCode))).toBeNull();
  });

  it("is chosen by the shopper where two territories share the letter", () => {
    expect(regionChoices(canada("X0A 0H0")).map(([code]) => code)).toEqual(["NT", "NU"]);
    expect(provinceOf(canada("X0A 0H0"))).toBe("");
    expect(placeProblem(canada("X0A 0H0"))?.field).toBe("province");
    expect(provinceOf(canada("X0A 0H0", "NU"))).toBe("NU");
    expect(placeProblem(canada("X0A 0H0", "NU"))).toBeNull();
  });

  it("follows the postal code when an earlier choice no longer fits it", () => {
    expect(provinceOf(canada("T2P 1J9", "NU"))).toBe("AB");
    expect(provinceOf(canada("X0A 0H0", "AB"))).toBe("");
  });

  it("is the state chosen for a US address", () => {
    expect(regionChoices(us(""))).toHaveLength(51);
    expect(placeProblem(us("98101"))?.field).toBe("province");
    expect(provinceOf(us("98101", "WA"))).toBe("WA");
    expect(placeProblem(us("98101-1234", "WA"))).toBeNull();
  });
});

describe("what is wrong with the place of a shipping estimate", () => {
  it.each([
    ["nothing typed", NO_PLACE, "Enter a full code, like A1A 1A1"],
    ["half a postal code", canada("T2P"), "Enter a full code, like A1A 1A1"],
    ["a first letter Canada Post doesn't use", canada("D1A 1A1"), "No Canadian code starts with D"],
    ["a short ZIP code", us("981", "WA"), "Enter a ZIP code, like 12345"],
  ])("%s", (_, place, message) => {
    expect(placeProblem(place)).toEqual({ field: "postalCode", message });
  });
});

it("asks for a price the way checkout does, with nothing but ids and quantities of the items", () => {
  const line = { variationId: "var-1", quantity: 2, name: "Rem Figure" };
  expect(estimateRequest([line], canada("T2P 1J9"))).toEqual({
    items: [{ variationId: "var-1", quantity: 2 }],
    shippingMethod: "standard",
    country: "CA",
    province: "AB",
    postalCode: "T2P 1J9",
  });
});
