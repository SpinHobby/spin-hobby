import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { MiniRow, PreorderCard, ProductCard, type CardActions } from "./ProductCards";
import { RecentlySold } from "./RecentlySold";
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

// The name a screen reader says, and voice control listens for, has to hold the words shown on the thing itself (WCAG 2.5.3).
describe("names hold the words on screen", () => {
  it("names a pre-order card's photo by the product and its badge", () => {
    render(<PreorderCard p={product({ status: "pre", images: ["https://example.test/a.jpg"] })} a={actions()} />);

    screen.getByRole("link", { name: "Figure PRE-ORDER" });
  });

  it("still says the product's name when it has no photo", () => {
    render(<PreorderCard p={product({ status: "pre" })} a={actions()} />);

    screen.getByRole("link", { name: "Figure PRE-ORDER" });
  });

  it("starts the small row's add button with its price", () => {
    render(<MiniRow p={product()} a={actions()} quickAdd />);

    screen.getByRole("button", { name: "$55.00 CAD. Add Figure to cart" });
  });

  it("says so in the small row when the product is in the cart", () => {
    render(<MiniRow p={product()} a={actions({ inCart: () => true, onViewCart: vi.fn() })} quickAdd />);

    screen.getByRole("button", { name: "$55.00 CAD. Figure is in your cart. View cart" });
  });
});

describe("the series on the small cards", () => {
  const flag = (on: boolean) => vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "smallCardSeries" && on);
  const plush = product({ name: "Hololive Usada Pekora Plush", series: "Hololive", character: "Usada Pekora", productType: "Plush" });
  const seriesLine = (container: HTMLElement) => container.querySelector(".sf-card__series");

  describe.each([
    ["PreorderCard", (p: Product) => <PreorderCard p={p} a={actions()} />],
    ["MiniRow", (p: Product) => <MiniRow p={p} a={actions()} />],
    ["RecentlySold", (p: Product) => <RecentlySold items={[p]} />],
  ])("%s", (_name, card) => {
    it("shows the series just above the short name", () => {
      flag(true);
      render(card(plush));
      expect(screen.getByText("Hololive").nextElementSibling).toBe(screen.getByText("Usada Pekora plush"));
    });

    it.each([null, "", " "])("shows no empty line when the series is %j", (series) => {
      flag(true);
      const { container } = render(card({ ...plush, series }));
      screen.getByText("Usada Pekora plush");
      expect(seriesLine(container)).toBeNull();
    });

    it("shows only the name while the flag is off", () => {
      flag(false);
      const { container } = render(card(plush));
      screen.getByText("Usada Pekora plush");
      expect(seriesLine(container)).toBeNull();
    });
  });
});
