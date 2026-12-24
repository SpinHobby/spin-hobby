import { describe, expect, it } from "vitest";
import { pageHeading, shortName } from "./productName";

const NAME = "Re:ZERO Relax Time Rem Flower Dress Figure";
const rem = { name: NAME, character: "Rem", productType: "Prize Figure" };

describe("shortName", () => {
  it("names a figure by its character and version, and by its full name without a version", () => {
    expect(shortName({ ...rem, version: "Flower Dress" })).toBe("Rem, Flower Dress");
    expect(shortName(rem)).toBe(NAME);
  });

  it("knows a figure by its category when it has no product type", () => {
    expect(shortName({ ...rem, productType: " ", category: "Scale Figures", version: "Flower Dress" })).toBe("Rem, Flower Dress");
  });

  it("names other goods by the character and the kind", () => {
    expect(shortName({ ...rem, productType: "Plush", category: "Figures" })).toBe("Rem plush");
    expect(shortName({ ...rem, productType: null, category: "Plushies" })).toBe(NAME);
  });
});

describe("pageHeading", () => {
  it("is the character and the line", () => {
    expect(pageHeading({ ...rem, productLine: "Relax Time" })).toBe("Rem, Relax Time");
  });

  it("is the character and the version when the line is not known", () => {
    expect(pageHeading({ ...rem, version: "Flower Dress" })).toBe("Rem, Flower Dress");
  });

  it("puts the version after the line", () => {
    expect(pageHeading({ ...rem, productLine: " Relax Time ", version: " Flower Dress " })).toBe("Rem, Relax Time, Flower Dress");
  });

  it("is the full name with neither a line nor a version", () => {
    expect(pageHeading(rem)).toBe(NAME);
    expect(pageHeading({ ...rem, productLine: " ", version: "" })).toBe(NAME);
  });

  it("is the full name without a character", () => {
    expect(pageHeading({ ...rem, character: null, productLine: "Relax Time", version: "Flower Dress" })).toBe(NAME);
    expect(pageHeading({ ...rem, character: " ", productLine: "Relax Time" })).toBe(NAME);
  });

  it("is the full name for goods that are not figures, and when the kind is not known", () => {
    expect(pageHeading({ ...rem, productType: "Plush", category: "Figures", productLine: "Relax Time" })).toBe(NAME);
    expect(pageHeading({ ...rem, productType: null, productLine: "Relax Time" })).toBe(NAME);
  });
});
