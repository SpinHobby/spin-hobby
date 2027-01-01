import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type Session } from "../../lib/api";
import { queryClient } from "../../lib/query";
import type { Product } from "../types";
import { productPath } from "./data";
import { holdHash, holding } from "./placeHold";
import Storefront from "./Storefront";

/** Who is signed in; nobody unless a test says so. */
const signedIn = vi.hoisted(() => ({ session: null as Session | null }));
vi.mock("../../lib/api", async (original) => ({
  ...(await original<typeof import("../../lib/api")>()),
  api: vi.fn(),
  getSession: () => signedIn.session,
  completeOAuthRedirect: async () => null,
}));
// (a place is held frame by frame against the real layout, which these tests do not have: placeHold.spec.ts covers it)
vi.mock("./placeHold", async (original) => ({
  ...(await original<typeof import("./placeHold")>()),
  holdHash: vi.fn(() => () => {}),
  holding: vi.fn(() => true),
}));
// the page as shoppers have it with every flag off
vi.mock("../../features", async (original) => ({ ...(await original<typeof import("../../features")>()), isOn: () => false }));
// the whole shop is drawn in each test: leave it time on a busy computer
vi.setConfig({ testTimeout: 30_000 });
const SOON = { timeout: 15_000 };

const product = (id: string, name: string, more: Partial<Product> = {}) =>
  ({
    id,
    variationId: `${id}-v`,
    name,
    series: null,
    character: null,
    category: null,
    images: [],
    priceCents: 5500,
    compareAtCents: null,
    currency: "CAD",
    status: "in",
    stockCount: 1,
    releaseMonth: null,
    orderByDate: null,
    rank: null,
    maxPerCustomer: null,
    ...more,
  }) as Product;
const REM = product("rem", "Rem Figure");
const MIKU = product("miku", "Miku Plush");

/** The server's products for a list's question; a test may answer with its own. */
let answer: (q: URLSearchParams) => unknown;
const lists = () =>
  vi
    .mocked(api)
    .mock.calls.map(([path]) => path)
    .filter((path) => path.startsWith("/products?"))
    .map((path) => new URLSearchParams(path.slice("/products?".length)));
const page = (items: Product[], more: object = {}) => ({ success: true, items, total: items.length, ...more });

const open = (address: string) => {
  // the page reads its first filters from the window's own address
  window.history.replaceState(null, "", address);
  const router = createMemoryRouter([{ path: "*", element: <Storefront /> }], { initialEntries: [address] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    router,
    at: () => router.state.location.pathname + router.state.location.search,
    back: () => act(async () => void (await router.navigate(-1))),
  };
};
const heart = () => screen.getByRole("button", { name: /^Wishlist, / });
const shopHeading = (name: RegExp | string) => screen.findByRole("heading", { level: 2, name }, SOON);
const save = (...ids: string[]) => localStorage.setItem("spinhobby-wishlist-v3", JSON.stringify(ids));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  const quiet = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal("ResizeObserver", quiet);
  vi.stubGlobal("IntersectionObserver", quiet);
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }));
  answer = (q) => {
    const all = [REM, MIKU];
    const ids = q.get("ids");
    return page(ids === null ? all : all.filter((p) => ids.split(",").includes(p.id)));
  };
  vi.mocked(api).mockImplementation((async (path: string) => {
    if (path === "/homepage")
      return { slides: [], featuredItems: [], preorders: [], ranking: [], newInStock: [], events: [], categories: [] };
    if (path === "/products/facets") return { total: 2, categories: [], shopCategories: [], status: { in: 2, pre: 0, out: 0 } };
    if (path.startsWith("/products?")) return answer(new URLSearchParams(path.slice("/products?".length)));
    if (path.startsWith("/square/catalog/")) return { item: REM };
    if (path === "/checkout/config") throw Object.assign(new Error("no settings in this test"), { status: 500 });
    return {};
  }) as typeof api);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  signedIn.session = null;
  vi.mocked(api).mockReset();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("the wishlist in the shop", () => {
  it("opens from the heart on a product page, with one press", async () => {
    save("rem");
    const shop = open("/product/rem");
    await screen.findByRole("heading", { level: 1, name: "Rem Figure" }, SOON);
    fireEvent.click(heart());
    await shopHeading(/^Your wishlist/);
    await waitFor(() => expect(lists().some((q) => q.get("ids") === "rem")).toBe(true), SOON);
    expect(shop.at()).toBe("/?wishlist=1");
    expect(heart().getAttribute("aria-pressed")).toBe("true");
    expect(document.title).toBe("Your wishlist | Spin Hobby");
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, nofollow");
  });

  it("is still there on Back from a product opened from it, and after a reload", async () => {
    save("rem");
    const shop = open("/?wishlist=1");
    const grid = (await shopHeading(/^Your wishlist/)).closest("section")!;
    fireEvent.click((await within(grid).findAllByRole("link", { name: /Rem Figure/ }, SOON))[0]);
    await waitFor(() => expect(shop.at()).toBe(productPath(REM)), SOON);
    await shop.back();
    await shopHeading(/^Your wishlist/);
    expect(shop.at()).toBe("/?wishlist=1");
  });

  it("closes with a second press of the heart, and when a section is chosen", async () => {
    save("rem");
    const shop = open("/?wishlist=1");
    await shopHeading(/^Your wishlist/);
    fireEvent.click(heart());
    await shopHeading(/^All products/);
    expect(shop.at()).toBe("/");
    fireEvent.click(heart());
    await shopHeading(/^Your wishlist/);
    fireEvent.click(within(screen.getByRole("navigation", { name: "Shop sections" })).getByRole("link", { name: "Figures" }));
    await waitFor(() => expect(shop.at()).toBe("/figures"), SOON);
    expect(heart().getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("heading", { level: 2, name: /^Your wishlist/ })).toBeNull();
  });

  it("lists every saved item, sold ones too, whatever filters the page had, in the chosen order", async () => {
    save("rem", "miku");
    answer = (q) => {
      const all = [REM, product("miku", "Miku Plush", { status: "out", stockCount: 0 })];
      const ids = q.get("ids")?.split(",") ?? [];
      const statuses = q.get("status")?.split(",") ?? ["in", "out"];
      return page(all.filter((p) => ids.includes(p.id) && statuses.includes(p.status) && !q.get("group")));
    };
    open("/plushies");
    await shopHeading(/^Shop .*plush/);
    fireEvent.click(screen.getByRole("button", { name: "Under $25" }));
    fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "price_desc" } });
    fireEvent.click(heart());
    const grid = (await shopHeading(/^Your wishlist/)).closest("section")!;
    expect((await within(grid).findAllByRole("link", { name: /Miku Plush/ }, SOON)).length).toBeGreaterThan(0);
    expect(within(grid).getAllByText(/Sold out/i).length).toBeGreaterThan(0);
    expect(within(grid).getAllByRole("link", { name: /Rem Figure/ }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Your wishlist is empty")).toBeNull();
    const asked = lists().filter((q) => q.has("ids"));
    expect(asked.map((q) => Object.fromEntries(q))).toEqual([{ limit: "30", sort: "price_desc", ids: "rem,miku" }]);
    // the controls that would do nothing here are away
    expect(screen.queryByRole("button", { name: "Under $25" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Sold out/ })).toBeNull();
  });

  it("is called empty only with nothing saved", async () => {
    open("/?wishlist=1");
    expect(await screen.findByText("Your wishlist is empty", {}, SOON)).toBeTruthy();
    cleanup();

    save("gone");
    open("/?wishlist=1");
    expect(await screen.findByText("Your saved items are no longer in the shop", {}, SOON)).toBeTruthy();
    expect(screen.queryByText("Your wishlist is empty")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Browse the shop" }));
    await shopHeading(/^All products/);
  });

  it("is not called empty while an account's list that failed to load is asked for again", async () => {
    signedIn.session = { user: { id: "u1", email: "shopper@example.com" } } as Session;
    const rest = vi.mocked(api).getMockImplementation()!;
    const reads: { give: (answer: { items: Product[] }) => void; fail: (e: Error) => void }[] = [];
    vi.mocked(api).mockImplementation(((path: string, init?: RequestInit) =>
      path === "/wishlist" ? new Promise<unknown>((give, fail) => reads.push({ give, fail })) : rest(path, init)) as typeof api);
    open("/?wishlist=1");
    await waitFor(() => expect(reads).toHaveLength(1), SOON);
    await act(async () => reads[0].fail(Object.assign(new Error("The server is busy."), { status: 500 })));
    const failed = (await screen.findByText("We couldn't load your wishlist right now", {}, SOON)).closest("section")!;
    fireEvent.click(within(failed).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads).toHaveLength(2), SOON);
    expect(screen.queryByText("Your wishlist is empty")).toBeNull();
    expect(within(failed).getByLabelText("Loading products")).toBeTruthy();
    await act(async () => reads[1].give({ items: [REM] }));
    expect((await within(failed).findAllByRole("link", { name: /Rem Figure/ }, SOON)).length).toBeGreaterThan(0);
  });
});

describe("the shop's list when a later request fails", () => {
  it("keeps its products and offers the next ones again beside them", async () => {
    let down = true;
    answer = (q) => {
      if (!q.get("cursor")) return page([REM], { total: 2, cursor: "2" });
      if (down) throw Object.assign(new Error("The server is busy."), { status: 500 });
      return page([MIKU], { total: 2 });
    };
    open("/figures");
    const grid = (await shopHeading(/^Shop .*figures/)).closest("section")!;
    fireEvent.click(await within(grid).findByRole("button", { name: "Show more" }, SOON));
    await within(grid).findByText("More products couldn't be loaded.", {}, SOON);
    expect(within(grid).getAllByRole("link", { name: /Rem Figure/ }).length).toBeGreaterThan(0);
    expect(screen.queryByText("We couldn't load the shop right now")).toBeNull();
    down = false;
    fireEvent.click(within(grid).getByRole("button", { name: "Try again" }));
    expect((await within(grid).findAllByRole("link", { name: /Miku Plush/ }, SOON)).length).toBeGreaterThan(0);
  });
});

describe("a list whose pieces have all sold", () => {
  const SOLD = [1, 2, 3, 4].map((n) => product(`sold-${n}`, `Sold Figure ${n}`, { status: "out", stockCount: 0 }));
  /** Nothing to buy; the sold pieces come when sold ones are asked for. */
  const allSold =
    (sold: Product[], more: object = {}) =>
    (q: URLSearchParams) =>
      (q.get("status") ?? "out").includes("out") ? page(sold.slice(0, Number(q.get("limit"))), { total: sold.length, ...more }) : page([]);
  const soldCounts = () => lists().filter((q) => q.get("status") === "out,closed");

  it("says so on a series page, and shows them in one press", async () => {
    answer = allSold(SOLD);
    open("/series/re-zero");
    await screen.findByText("All 4 pieces here have sold", {}, SOON);
    expect(soldCounts().map((q) => Object.fromEntries(q))).toEqual([
      { limit: "1", sort: "featured", status: "out,closed", series: "re-zero" },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Show sold pieces" }));
    expect((await screen.findAllByRole("link", { name: /Sold Figure 4/ }, SOON)).length).toBeGreaterThan(0);
    expect(screen.queryByText("All 4 pieces here have sold")).toBeNull();
  });

  it("says so for a search of a sold piece, and keeps the spelling help for a mistyped one", async () => {
    answer = allSold(SOLD.slice(0, 1));
    open("/?q=sold+figure+1");
    await screen.findByText("This piece has sold", {}, SOON);
    cleanup();
    queryClient.clear();

    answer = allSold(SOLD.slice(0, 1), { closeMatches: true });
    open("/?q=sould+figure+1");
    await screen.findByText("No results for “sould figure 1”", {}, SOON);
    expect(screen.queryByText("This piece has sold")).toBeNull();
  });

  it("says nothing matches when there are no sold ones either", async () => {
    answer = () => page([]);
    open("/series/re-zero");
    await screen.findByText("Nothing matches these filters", {}, SOON);
    expect(soldCounts()).toHaveLength(1);
  });

  it("asks nothing more for a list with products", async () => {
    open("/figures");
    expect((await screen.findAllByRole("link", { name: /Rem Figure/ }, SOON)).length).toBeGreaterThan(0);
    expect(soldCounts()).toHaveLength(0);
  });
});

describe("where a product page opens", () => {
  beforeEach(async () => {
    // the home page goes to its top two frames after it opens: let an earlier test's do so first
    for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
    vi.mocked(window.scrollTo).mockClear();
    vi.mocked(holdHash).mockClear();
  });

  it("opens at the place the link names", async () => {
    open("/product/rem/rem-figure#reviews");
    await screen.findByRole("heading", { level: 1, name: "Rem Figure" }, SOON);
    expect(vi.mocked(holdHash).mock.calls).toEqual([["reviews"]]);
    expect(window.scrollTo).not.toHaveBeenCalledWith(0, 0);
  });

  it.each([
    ["is held there again when the address gets the product's new name", true, 2],
    ["is left where the visitor went when the address gets the product's new name", false, 1],
  ])("%s", async (_, still, holds) => {
    vi.mocked(holding).mockReturnValue(still);
    const shop = open("/product/rem/old-name#reviews");
    await waitFor(() => expect(shop.at()).toBe(productPath(REM)), SOON);
    await screen.findByRole("heading", { level: 1, name: "Rem Figure" }, SOON);
    await new Promise((done) => setTimeout(done, 300)); // the page is drawn at the new address a moment after the router has it
    expect(shop.router.state.location.hash).toBe("#reviews");
    expect(holdHash).toHaveBeenCalledTimes(holds);
    expect(window.scrollTo).not.toHaveBeenCalledWith(0, 0);
  });

  it.each(["", "#%E0%A4"])("opens at the top without one that can be read (%j)", async (hash) => {
    open(`/product/rem/rem-figure${hash}`);
    await screen.findByRole("heading", { level: 1, name: "Rem Figure" }, SOON);
    expect(holdHash).not.toHaveBeenCalled();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });
});
