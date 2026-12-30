import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import type { Product } from "../types";
import { ProductHeading } from "./ProductHeading";

const figure: Product = {
  id: "item-1",
  variationId: "var-1",
  name: "Re:ZERO Relax Time Rem Flower Dress Figure",
  series: "Re:ZERO",
  character: "Rem",
  productType: "Prize Figure",
  productLine: "Relax Time",
  manufacturer: "Banpresto",
  category: "Figures",
  images: [],
  priceCents: 5500,
  compareAtCents: null,
  currency: "CAD",
  status: "in",
  stockCount: null,
  releaseMonth: null,
  orderByDate: null,
  rank: null,
  maxPerCustomer: null,
};
const show = (overrides: Partial<Product> = {}) =>
  render(<ProductHeading p={{ ...figure, ...overrides }} />, { wrapper: MemoryRouter }).container;

afterEach(cleanup);

describe("ProductHeading", () => {
  it("shows the character and the line under the series, which is a link, and the maker", () => {
    const box = show();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Rem, Relax Time");
    expect(box.querySelector(".sf-pp__eyebrow")?.textContent).toBe("Re:ZERO · Banpresto");
    expect(screen.getByRole("link", { name: "Re:ZERO" }).getAttribute("href")).toBe("/series/re-zero");
  });

  it("shows no stray dot when only one of the two is known", () => {
    expect(show({ manufacturer: null }).querySelector(".sf-pp__eyebrow")?.textContent).toBe("Re:ZERO");
    cleanup();
    expect(show({ series: null }).querySelector(".sf-pp__eyebrow")?.textContent).toBe("Banpresto");
  });

  it("leaves the line out when neither is known", () => {
    expect(show({ series: null, manufacturer: null }).querySelector(".sf-pp__eyebrow")).toBeNull();
  });
});
