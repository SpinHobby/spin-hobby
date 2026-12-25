import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BannerAd } from "../../components/shop/adRules";
import { BannerAds } from "../../components/shop/BannerAds";
import { RecentlySold } from "../../components/shop/RecentlySold";
import { SeriesTiles } from "../../components/shop/SeriesTiles";
import type { Product } from "../types";
import { Fresh } from "./Fresh";
import { homeClickOf } from "./homeClicks";
import { MiniRow, PreorderCard, ProductCard, type CardActions } from "./ProductViews";
import { Under35 } from "./Under35";
import { VarietyWall } from "./VarietyWall";

afterEach(cleanup);

const product = (n: number): Product => ({
  id: `item-${n}`,
  variationId: `var-${n}`,
  name: `Figure ${n}`,
  series: null,
  character: null,
  category: null,
  images: ["https://example.test/a.jpg"],
  priceCents: 5500,
  compareAtCents: null,
  currency: "CAD",
  status: "in",
  stockCount: null,
  releaseMonth: null,
  orderByDate: null,
  rank: null,
  maxPerCustomer: null,
});
const actions: CardActions = {
  currency: "CAD",
  inCart: () => false,
  wished: () => false,
  onAdd: vi.fn(),
  onNotify: vi.fn(),
  onWish: vi.fn(),
  onOpen: vi.fn(),
};
const p = product(1);

/** Draws a block, presses everything in it that can be pressed, and gives what each press counted as, by the kind of element. */
function press(block: ReactNode) {
  const counted: Record<"links" | "buttons", (string | null)[]> = { links: [], buttons: [] };
  const { container } = render(
    <div
      onClickCapture={(e) => {
        // the test page stays where it is: only what the press counts as matters here
        e.preventDefault();
        e.stopPropagation();
        counted[(e.target as Element).closest("a") ? "links" : "buttons"].push(homeClickOf(e.target));
      }}
    >
      {block}
    </div>,
  );
  for (const el of container.querySelectorAll("a, button")) fireEvent.click(el);
  return counted;
}

const card = <ProductCard p={p} a={actions} />;
const grid = <section id="shop">{card}</section>;
const wall = <VarietyWall items={[1, 2, 3, 4, 5, 6].map(product)} count={6} currency="CAD" a={actions} waiting={false} />;
const preorders = (
  <section className="sf-preorders">
    <PreorderCard p={p} a={actions} />
  </section>
);
const list = (name: string) => (
  <div data-list={name}>
    <MiniRow p={p} a={actions} quickAdd />
  </div>
);

describe("homeClickOf", () => {
  // a card, a pre-order and a line of a list each open their product from the photo and from the name
  it.each<[string, ReactNode, number]>([
    ["home_click_wall", wall, 6],
    ["home_click_preorders", preorders, 2],
    ["home_click_ranking", list("ranking"), 2],
    ["home_click_arrived", list("arrived"), 2],
    ["home_click_recent", <section className="sf-recent">{card}</section>, 2],
    ["home_click_under35", <Under35 a={actions} items={[p]} />, 2],
    ["home_click_grid", grid, 2],
    ["home_click_sold", <RecentlySold items={[p]} />, 1],
  ])("counts each link to a product as %s, and no button", (click, block, links) => {
    const counted = press(block);
    expect(counted.links).toEqual(Array(links).fill(click));
    expect(counted.buttons.every((c) => c === null)).toBe(true);
  });

  it("counts neither the heart nor Add to cart", () => {
    expect(press(grid).buttons).toEqual([null, null]);
  });

  it("counts the products of Added this week, not its link to all new arrivals", () => {
    const counted = press(<Fresh a={actions} items={[p]} wide={false} onOpen={vi.fn()} />);
    expect(counted.links).toEqual([null, "home_click_fresh", "home_click_fresh"]);
  });

  it("counts a press on the photo inside a link", () => {
    render(grid);
    expect(homeClickOf(screen.getByAltText("Figure 1"))).toBe("home_click_grid");
  });

  it("counts the banner's photos, and its button only when that leads to a product", () => {
    const ad: BannerAd = { id: "ad-1", headline: "New", subheading: null, image_url: null, link_url: null, button_text: "Look" };
    const linksOf = (over: Partial<BannerAd>) => press(<BannerAds ads={[{ ...ad, ...over }]} currency="CAD" />).links;
    expect(linksOf({ link_url: "/pre-orders", products: [p] })).toEqual(["home_click_banner", null]);
    cleanup();
    expect(linksOf({ link_url: "/product/item-9" })).toEqual(["home_click_banner"]);
    cleanup();
    expect(linksOf({ link_url: "https://example.test/product/item-9" })).toEqual([null]);
  });

  it("counts a series tile, which opens a series and not a product", () => {
    const series = ["One", "Two", "Three", "Four"].map((name) => ({
      name,
      count: 2,
      productId: name,
      image: "https://example.test/a.jpg",
    }));
    const counted = press(<SeriesTiles series={series} hrefFor={(name) => `/series/${name}`} />);
    expect(counted.links).toEqual(Array(4).fill("home_click_series"));
  });

  it("counts nothing outside the blocks, or without an element", () => {
    render(<a href="/product/item-1">Elsewhere</a>);
    expect(homeClickOf(screen.getByText("Elsewhere"))).toBeNull();
    expect(homeClickOf(null)).toBeNull();
    expect(homeClickOf(document)).toBeNull();
  });
});
