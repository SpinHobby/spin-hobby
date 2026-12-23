import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductCard, type CardActions } from "./ProductCards";
import type { Product } from "../../v3/types";

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: "item-1",
    variationId: "var-1",
    name: "Figure",
    series: null,
    character: null,
    category: null,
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
    ...overrides,
  };
}

function actions(overrides: Partial<CardActions> = {}): CardActions {
  return {
    currency: "CAD",
    inCart: () => false,
    wished: () => false,
    onAdd: vi.fn(),
    onNotify: vi.fn(),
    onWish: vi.fn(),
    onOpen: vi.fn(),
    ...overrides,
  };
}

afterEach(cleanup);

describe("ProductCard", () => {
  // Buy now is a list-card (horizontal) feature only, and only shows up when the page gives onBuyNow.
  it("shows Add to cart and Buy now when the page gives onBuyNow", () => {
    const p = product();
    render(<ProductCard p={p} a={actions({ onBuyNow: vi.fn() })} layout="horizontal" />);

    screen.getByRole("button", { name: "Add to cart" });
    screen.getByRole("button", { name: `Buy ${p.name} now` });
  });

  it("shows no Buy now when sold out, even with onBuyNow given, and offers Notify me instead", () => {
    const p = product({ status: "out" });
    render(<ProductCard p={p} a={actions({ onBuyNow: vi.fn() })} layout="horizontal" />);

    screen.getByRole("button", { name: "Notify me" });
    expect(screen.queryByRole("button", { name: `Buy ${p.name} now` })).toBeNull();
    expect(screen.queryByText("Buy now")).toBeNull();
  });

  it("shows no Buy now when the page gives no onBuyNow", () => {
    const p = product();
    render(<ProductCard p={p} a={actions()} layout="horizontal" />);

    screen.getByRole("button", { name: "Add to cart" });
    expect(screen.queryByText("Buy now")).toBeNull();
  });
});
