import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, getSession, type Session } from "@/lib/api";
import * as features from "@/features";
import type { Product } from "../types";
import { Wishlist } from "./Wishlist";

vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: vi.fn(),
  getSession: vi.fn(),
  completeOAuthRedirect: vi.fn(async () => undefined),
}));

const product = (id: string, extra: Partial<Product> = {}): Product => ({
  id,
  variationId: `${id}-v`,
  name: `Figure ${id}`,
  series: null,
  character: null,
  category: null,
  images: [],
  priceCents: 5500,
  compareAtCents: null,
  currency: "CAD",
  status: "in",
  stockCount: 3,
  releaseMonth: null,
  orderByDate: null,
  rank: null,
  maxPerCustomer: null,
  ...extra,
});

let saved: Product[];
beforeEach(() => {
  saved = [
    product("a"),
    product("b", { status: "low", stockCount: 1 }),
    product("c", { compareAtCents: 6000 }),
    product("d", { status: "out", stockCount: 0 }),
    product("e"),
    product("f"),
  ];
  vi.mocked(getSession).mockReturnValue({ user: { id: "u1", email: "fan@example.com" } } as Session);
  vi.mocked(api).mockImplementation(async (path) => (path === "/wishlist" ? { items: saved } : {}));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = () =>
  render(
    <MemoryRouter>
      <Wishlist />
    </MemoryRouter>,
  );
const shown = () => screen.queryAllByRole("article").map((card) => within(card).getByRole("heading").textContent);
const chip = (name: RegExp) => screen.findByRole("button", { name });

describe("the wishlist's filters", () => {
  it("count what is saved and show only what matches", async () => {
    show();
    await chip(/^All · 6$/);
    expect(shown()).toHaveLength(5); // a page
    fireEvent.click(await chip(/^Low stock · 1$/));
    expect(shown()).toEqual(["Figure b"]);
    fireEvent.click(await chip(/^Price drops · 1$/));
    expect(shown()).toEqual(["Figure c"]);
    fireEvent.click(await chip(/^Sold · 1$/));
    expect(shown()).toEqual(["Figure d"]);
  });

  it("say so when nothing matches", async () => {
    show();
    fireEvent.click(await chip(/^Pre-order · 0$/));
    screen.getByText("Nothing you saved is a pre-order right now.");
    expect(shown()).toEqual([]);
  });

  it("start again from the first page, and a page that empties shows the one before", async () => {
    show();
    await chip(/^All · 6$/);
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(shown()).toEqual(["Figure f"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Figure f" }));
    expect(shown()).toHaveLength(5);
    fireEvent.click(await chip(/^Low stock · 1$/));
    expect(shown()).toEqual(["Figure b"]);
  });

  it("are not there while the flag is off", async () => {
    vi.spyOn(features, "isOn").mockImplementation((f) => f !== "wishlistFilters");
    show();
    await screen.findAllByRole("article");
    expect(screen.queryByRole("group", { name: "Filter by status" })).toBeNull();
    expect(shown()).toHaveLength(5);
  });
});

describe("sharing the wishlist", () => {
  const copied = vi.fn(async (_: string) => undefined);
  beforeEach(() => {
    copied.mockClear();
    vi.stubGlobal("navigator", { ...window.navigator, clipboard: { writeText: copied } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("copies a link that holds the product ids and nothing about the shopper", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Share$/ }));
    const everyone = within(screen.getByRole("region", { name: "Anyone with the link" }));
    fireEvent.click(everyone.getByRole("button", { name: "Copy link" }));
    await screen.findByText("Link copied");
    expect(copied).toHaveBeenCalledWith(`${window.location.origin}/wishlist/shared?access=view&ids=a,b,c,d,e,f`);
  });

  it("still copies one product's own page from its card", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Share Figure a" }));
    await screen.findByText("Link copied");
    expect(copied).toHaveBeenCalledWith(`${window.location.origin}/product/a/figure-a`);
  });

  it("is not there while the flag is off", async () => {
    vi.spyOn(features, "isOn").mockImplementation((f) => f !== "wishlistShare");
    show();
    await screen.findAllByRole("article");
    expect(screen.queryByRole("button", { name: /^↗ Share$/ })).toBeNull();
  });
});
