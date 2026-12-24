import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import type { Product } from "../../v3/types";
import { bannerAds, type BannerAd } from "./adRules";
import { BannerAds } from "./BannerAds";

const flag = (on: boolean) => vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "productsHero" && on);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const product = (id: string, over: Partial<Product> = {}): Product => ({
  id,
  variationId: `${id}-v`,
  name: `Item ${id}`,
  series: null,
  character: null,
  category: null,
  images: [`/photos/${id}.jpg`],
  priceCents: 2500,
  compareAtCents: null,
  currency: "CAD",
  status: "in",
  stockCount: 1,
  releaseMonth: null,
  orderByDate: null,
  rank: null,
  maxPerCustomer: null,
  ...over,
});

const ad = (id: string, over: Partial<BannerAd> = {}): BannerAd => ({
  id,
  headline: `Headline ${id}`,
  subheading: null,
  image_url: null,
  link_url: null,
  backdrop: "products",
  products: [],
  ...over,
});

/** What the shop's API answers while no ad is live: three welcome ads, each with its own recent products behind it. */
const welcomeAds = () =>
  [0, 1, 2].map((i) => ad(`default-${i}`, { is_default: true, products: [product(`w${i}a`), product(`w${i}b`), product(`w${i}c`)] }));

const ids = (ads: BannerAd[]) => ads.map((a) => a.id);
const productIds = (ads: BannerAd[]) => ads[0].products?.map((p) => p.id);

describe("bannerAds", () => {
  it("leaves the welcome ads as they are while the flag is off", () => {
    flag(false);
    const ads = welcomeAds();
    expect(bannerAds(ads, [product("n")])).toBe(ads);
  });

  it("puts one products hero in place of the three welcome ads", () => {
    flag(true);
    const shown = bannerAds(welcomeAds(), []);
    expect(shown).toHaveLength(1);
    expect(shown[0].headline).toBe("One of each. When it's gone, it's gone.");
    expect(productIds(shown)).toEqual(["w0a", "w0b", "w0c", "w1a", "w1b"]);
  });

  it("knows a welcome ad by its id when the shop does not send is_default", () => {
    flag(true);
    expect(ids(bannerAds([ad("default-0", { products: [product("a")] })], []))).toEqual(["products-hero"]);
  });

  it("uses the newest items in stock when the shop sends no ads at all", () => {
    flag(true);
    expect(productIds(bannerAds([], [product("n1"), product("n2")]))).toEqual(["n1", "n2"]);
  });

  it("shows each item once, and only what is in stock with a price and a photo", () => {
    flag(true);
    const products = [
      product("sold", { status: "out" }),
      product("closed", { status: "closed" }),
      product("pre", { status: "pre" }),
      product("ask", { priceCents: 0 }),
      product("bare", { images: [] }),
      product("low", { status: "low" }),
    ];
    expect(productIds(bannerAds([ad("default-0", { products })], [product("low"), product("n")]))).toEqual(["low", "n"]);
  });

  it("keeps what the shop sent when nothing is in stock", () => {
    flag(true);
    const ads = [ad("default-0", { products: [product("pre", { status: "pre" })] })];
    expect(bannerAds(ads, [])).toBe(ads);
    expect(bannerAds([], [])).toEqual([]);
  });

  it("never replaces an ad the shop has live", () => {
    flag(true);
    const ads = [ad("christmas")];
    expect(bannerAds(ads, [product("n")])).toBe(ads);
  });
});

describe("prices on the banner's product photos", () => {
  const picked = ad("picked", {
    products: [
      product("a", { priceCents: 123456 }),
      product("sold", { status: "out" }),
      product("ask", { priceCents: 0 }),
      product("pre", { status: "pre", priceCents: 4000 }),
    ],
  });
  const words = () => screen.getAllByRole("link").map((link) => link.textContent?.trim());

  it("shows none while the flag is off", () => {
    flag(false);
    const { container } = render(<BannerAds ads={[picked]} currency="CAD" />);
    expect(words()).toEqual(["", "", "", ""]);
    expect(container.querySelector("[data-prices]")).toBeNull();
  });

  it("shows each price, says a sold item is sold out, and leaves an item with no online price without one", () => {
    flag(true);
    render(<BannerAds ads={[picked]} currency="CAD" />);
    expect(words()).toEqual(["$1,234.56 CAD", "Sold out", "", "$40.00 CAD"]);
    expect(screen.getByRole("link", { name: "Item a $1,234.56 CAD" })).toBeTruthy();
  });

  it("follows the shopper's currency, marked as an estimate in US dollars", () => {
    flag(true);
    render(<BannerAds ads={[ad("one", { products: [product("a", { priceCents: 10000 })] })]} currency="USD" />);
    expect(words()).toEqual(["≈$73.00 USD"]);
  });
});

describe("the products hero in the banner", () => {
  it("carries the page's h1, has no controls and does not move", () => {
    vi.useFakeTimers();
    flag(true);
    render(<BannerAds ads={bannerAds(welcomeAds(), [])} heading="Anime merch" currency="CAD" />);
    act(() => void vi.advanceTimersByTime(30_000));
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Anime merch"]);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("One of each. When it's gone, it's gone.");
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("one live ad stays still, with no controls", () => {
    vi.useFakeTimers();
    flag(true);
    render(<BannerAds ads={bannerAds([ad("only", { products: [product("a")] })], [product("n")])} currency="CAD" />);
    act(() => void vi.advanceTimersByTime(30_000));
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Headline only");
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("several live ads still take turns", () => {
    vi.useFakeTimers();
    flag(true);
    render(<BannerAds ads={bannerAds([ad("one"), ad("two")], [product("n")])} currency="CAD" />);
    expect(screen.getByRole("button", { name: "Next announcement" })).toBeTruthy();
    act(() => void vi.advanceTimersByTime(7_000));
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Headline two");
  });
});

describe("swiping the banner on a touch screen", () => {
  const only = (on: string | null) => vi.spyOn(features, "isOn").mockImplementation((feature) => feature === on);
  const three = [ad("one", { link_url: "/preorders" }), ad("two"), ad("three")];
  const headline = () => screen.getByRole("heading", { level: 2 }).textContent;
  const swipe = (dx: number) => {
    const banner = screen.getByRole("group", { name: "Announcements" });
    const finger = { pointerType: "touch", isPrimary: true, clientY: 100 };
    fireEvent.pointerDown(banner, { clientX: 200, ...finger });
    fireEvent.pointerUp(banner, { clientX: 200 + dx, ...finger });
  };

  it.each(["livelyMotion", "cloverTheme"])("changes the ad once and stops it moving by itself (%s)", (on) => {
    vi.useFakeTimers();
    only(on);
    render(<BannerAds ads={three} currency="CAD" />);
    swipe(-100);
    expect(headline()).toBe("Headline two");
    act(() => void vi.advanceTimersByTime(30_000));
    expect(headline()).toBe("Headline two");
    expect(screen.getByRole("button", { name: "Play announcements" })).toBeTruthy();
    swipe(100);
    swipe(100);
    expect(headline()).toBe("Headline three");
  });

  it("does nothing while both flags are off", () => {
    only(null);
    const { container } = render(<BannerAds ads={three} currency="CAD" />);
    swipe(-100);
    expect(headline()).toBe("Headline one");
    expect(container.querySelector("[data-swipe]")).toBeNull();
  });

  it("does nothing with one ad", () => {
    only("livelyMotion");
    const { container } = render(<BannerAds ads={[ad("only")]} currency="CAD" />);
    swipe(-100);
    expect(headline()).toBe("Headline only");
    expect(container.querySelector("[data-swipe]")).toBeNull();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("swaps at once, with no old pictures leaving, for people who ask for less motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("prefers-reduced-motion") }));
    only("livelyMotion");
    const { container } = render(<BannerAds ads={three} currency="CAD" />);
    swipe(-100);
    expect(headline()).toBe("Headline two");
    expect(container.querySelector(".is-leaving")).toBeNull();
  });
});

describe("an ad's own photo", () => {
  const photo = () => document.querySelector<HTMLElement>(".sf-hero__photo img")!.style;
  const show = (over: Partial<BannerAd>) =>
    render(<BannerAds ads={[ad("booth", { backdrop: "photo", image_url: "/booth.webp", ...over })]} currency="CAD" />);

  it("is framed on the point the owner marked", () => {
    show({ photo_focus: { x: 80, y: 25, zoom: 2 } });
    expect(["--fx", "--fy", "--fz"].map((v) => photo().getPropertyValue(v))).toEqual(["80%", "25%", "2"]);
  });

  it.each([null, undefined])("keeps its middle without one, also from a shop that does not send it (%s)", (photo_focus) => {
    show({ photo_focus });
    expect(photo().length).toBe(0);
  });
});
