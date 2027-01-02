import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { resultsSentence } from "./resultsNews";
import Storefront from "./Storefront";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));
vi.mock("../../features", async (original) => ({ ...(await original<typeof import("../../features")>()), isOn: () => false }));
const said = vi.hoisted(() => [] as string[]);
vi.mock("../../components/hooks", async (original) => {
  const say = (text: string) => void said.push(text);
  return { ...(await original<typeof import("../../components/hooks")>()), announce: say, useAnnouncer: () => say };
});

describe("resultsSentence", () => {
  const list = { query: "", wishOnly: false, total: 12, failed: false };
  it.each([
    [{ query: "nendoroid" }, "12 results for nendoroid."],
    [{ query: " nendoroid ", total: 1 }, "1 result for nendoroid."],
    [{ query: "nendroid", closeMatches: true }, "Nothing matched nendroid exactly. 12 close matches."],
    [{ query: "nendroid", closeMatches: true, total: 1 }, "Nothing matched nendroid exactly. 1 close match."],
    [{ query: "nendoroid", total: 0 }, "No results for nendoroid."],
    [{}, "12 items."],
    [{ total: 1 }, "1 item."],
    [{ total: 0 }, "Nothing matches these filters."],
    [{ wishOnly: true, total: 3 }, "Wishlist: 3 items."],
    [{ wishOnly: true, total: 0 }, "Your wishlist is empty."],
    [{ wishOnly: true, total: 0, saved: 2 }, "Your saved items are no longer in the shop."],
    [{ wishOnly: true, total: 0, failed: true }, "We couldn't load your wishlist right now."],
    [{ query: "nendoroid", total: 0, sold: 1 }, "This piece has sold."],
    [{ total: 0, sold: 4 }, "All 4 pieces here have sold."],
    [{ failed: true, query: "nendoroid" }, "We couldn't load the shop right now."],
  ])("%o: %s", (now, sentence) => {
    expect(resultsSentence({ ...list, ...now })).toBe(sentence);
  });
});

describe("the shop's list", () => {
  const WAIT = { timeout: 15_000 };
  vi.setConfig({ testTimeout: 60_000 });
  let totals: (q: URLSearchParams) => number;
  let failing = false;

  const listCalls = () => vi.mocked(api).mock.calls.filter(([path]) => path.startsWith("/products?")).length;
  async function open(path = "/") {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Storefront />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText("34 items", undefined, WAIT);
    await pause();
  }
  /** Longer than the list's own pauses, so anything that was going to be said has been. */
  const pause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 700)));
  const hears = async (...words: string[]) => {
    await waitFor(() => expect(said).toEqual(words), WAIT);
    await pause();
    expect(said).toEqual(words);
    said.length = 0;
  };
  function search(text: string) {
    fireEvent.change(screen.getByRole("combobox", { name: "Search" }), { target: { value: text } });
    fireEvent.submit(screen.getByRole("search"));
  }
  const sortBy = (value: string) => fireEvent.change(screen.getByLabelText("Sort"), { target: { value } });

  beforeEach(() => {
    localStorage.clear();
    queryClient.clear();
    said.length = 0;
    failing = false;
    totals = (q) => (q.get("q") === "nendoroid" ? 12 : q.get("q") ? 0 : q.has("ids") ? 0 : 34);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal("scrollTo", vi.fn());
    vi.mocked(api).mockImplementation((async (path: string) => {
      await new Promise((resolve) => setTimeout(resolve, 20)); // as over a network, never at once
      const [name, query] = path.split("?");
      if (name === "/products") {
        if (failing) return Promise.reject(new Error("No answer."));
        const total = totals(new URLSearchParams(query));
        const item = { id: "p1", variationId: "v1", name: "Rem Figure", images: [], priceCents: 1000, currency: "CAD", status: "in" };
        return Promise.resolve({ items: total ? [item] : [], total, cursor: total ? "next" : undefined });
      }
      if (name === "/homepage")
        return Promise.resolve({ slides: [], categories: [], ranking: [], preorders: [], newInStock: [], featuredItems: [] });
      if (name === "/products/facets")
        return Promise.resolve({ total: 34, categories: [], shopCategories: [], status: { in: 34, pre: 0, out: 0 } });
      return Promise.reject(Object.assign(new Error("Not found."), { status: 404 }));
    }) as typeof api);
  });
  afterEach(() => {
    cleanup();
    queryClient.clear();
    vi.unstubAllGlobals();
    vi.mocked(api).mockReset();
  });

  it("is said once after a search: how many, none, and that it could not be loaded, then again after Try again", async () => {
    await open();
    expect(said).toEqual([]);
    search("nendoroid");
    await hears("12 results for nendoroid.");
    search("zzz");
    await hears("No results for zzz.");
    failing = true;
    search("rem");
    await hears("We couldn't load the shop right now.");
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await hears("We couldn't load the shop right now.");
  });

  it("is said after a change of sort, availability, price and the wishlist, also when it was loaded before", async () => {
    await open();
    sortBy("new");
    await hears("34 items.");
    const loads = listCalls();
    sortBy("featured");
    await hears("34 items.");
    expect(listCalls()).toBe(loads);

    totals = () => 1;
    fireEvent.click(screen.getByRole("checkbox", { name: /Sold out/ }));
    await hears("1 item.");
    totals = () => 0;
    fireEvent.click(screen.getByRole("button", { name: "Under $25" }));
    await hears("Nothing matches these filters.");
    fireEvent.click(screen.getByRole("button", { name: /^Wishlist/ }));
    await hears("Your wishlist is empty.");
  });

  it("is said for a wishlist opened from another page, and for a list whose pieces have all sold once that is known", async () => {
    await open("/figures");
    fireEvent.click(screen.getByRole("button", { name: /^Wishlist/ }));
    await hears("Your wishlist is empty.");

    totals = (q) => (!q.get("q") ? 34 : q.get("status") === "out,closed" ? 4 : 0);
    search("nendoroid");
    await hears("All 4 pieces here have sold.");
    totals = () => 4;
    fireEvent.click(screen.getByRole("button", { name: "Show sold pieces" }));
    await hears("4 results for nendoroid.");
  });

  it("is not said for a page change, a press that changes nothing, typing, Show more or a quiet refresh", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Any" }));
    await pause();
    fireEvent.click(screen.getAllByRole("link", { name: "Figures" })[0]);
    await pause();
    fireEvent.change(screen.getByRole("combobox", { name: "Search" }), { target: { value: "rem" } });
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }, WAIT));
    await pause();
    await act(() => queryClient.refetchQueries({ queryKey: ["products", "list"], type: "active" }));
    await pause();
    expect(said).toEqual([]);
  });

  it("is dropped when the shopper goes on to another page before it is there", async () => {
    await open();
    sortBy("new");
    fireEvent.click(screen.getAllByRole("link", { name: "Figures" })[0]);
    await pause();
    expect(said).toEqual([]);
  });
});
