import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../lib/api";
import * as features from "../../features";
import { ALL, DEFAULT_AVAIL, isPlainHome, type Filters } from "./data";
import { PriceEntries } from "./PriceEntries";
import { PRICE_ENTRIES, priceOfAddress } from "./priceRanges";
import { startFilters } from "./startFilters";

/** Stands in for the browser's observer: `near()` says the row came near the screen. */
let near: () => void;
beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(seen: (entries: { isIntersecting: boolean }[]) => void) {
        near = () => act(() => seen([{ isIntersecting: true }]));
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

/** Answers each range's count from its lowest price ("0.01", "30", "50", "100"). */
const answer = (totals: Record<string, number>) =>
  vi.spyOn(api, "api").mockImplementation((path: string) => {
    const min = new URLSearchParams(path.split("?")[1]).get("min") ?? "";
    return Promise.resolve({ items: [], total: totals[min] ?? 0 }) as never;
  });
const show = (onOpen = vi.fn()) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PriceEntries onOpen={onOpen} />
    </QueryClientProvider>,
  );
  return onOpen;
};

describe("PriceEntries", () => {
  it("asks for nothing until the row is near the screen, then one small question per range", async () => {
    const calls = answer({ "0.01": 3, "30": 1, "50": 2, "100": 4 });
    show();
    expect(calls).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    near();
    expect(await screen.findAllByRole("link")).toHaveLength(4);
    expect(calls).toHaveBeenCalledTimes(4);
    for (const [path] of calls.mock.calls) {
      const q = new URLSearchParams(path.split("?")[1]);
      expect(q.get("limit")).toBe("1");
      expect(q.get("status")).toBe("in,low,pre");
    }
  });

  it("leaves out a range with nothing to buy, and says the price is in CAD", async () => {
    answer({ "0.01": 3, "30": 1, "50": 0, "100": 4 });
    show();
    near();
    const links = await screen.findAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/?price=under-30", "/?price=30-50", "/?price=100-up"]);
    expect(links.map((a) => a.textContent)).toEqual(["Under $30 (CAD)3 items", "$30 to $50 (CAD)1 item", "$100 and up (CAD)4 items"]);
  });

  it("is no row at all with every range empty, or when the counts fail", async () => {
    answer({});
    show();
    near();
    await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
    cleanup();
    vi.spyOn(api, "api").mockRejectedValue(new Error("down"));
    show();
    near();
    await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
  });

  it("opens a range in the shop, and leaves a new-tab click to the browser", async () => {
    answer({ "30": 1 });
    const onOpen = show();
    near();
    const link = await screen.findByRole("link");
    // stops the test page from following the link the row leaves alone
    link.parentElement!.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link, { ctrlKey: true });
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledWith("/?price=30-50");
  });
});

describe("the price ranges", () => {
  it("meet without overlapping, and leave out items without a price", () => {
    const at = (dollars: number) => PRICE_ENTRIES.filter((e) => dollars >= e.min && (e.max === null || dollars < e.max)).map((e) => e.slug);
    expect(at(0)).toEqual([]);
    expect(at(29.99)).toEqual(["under-30"]);
    expect(at(30)).toEqual(["30-50"]);
    expect(at(50)).toEqual(["50-100"]);
    expect(at(100)).toEqual(["100-up"]);
  });

  it("are read from the address; an unknown one or a search is no price", () => {
    const read = (search: string) => priceOfAddress(new URLSearchParams(search))?.slug ?? null;
    expect(read("?price=30-50")).toBe("30-50");
    expect(read("?price=30-50&utm_source=x")).toBe("30-50");
    expect(read("?price=20-40")).toBeNull();
    expect(read("?price=30-50&q=miku")).toBeNull();
    expect(read("")).toBeNull();
  });

  it("are the first filter of a page opened at their address, which is not the plain home page", () => {
    window.history.replaceState(null, "", "/?price=100-up");
    expect(startFilters().price).toBe("$100 and up");
    const home: Filters = {
      nav: "Home",
      category: ALL,
      categoryId: null,
      avail: DEFAULT_AVAIL,
      price: "Any",
      sort: "mixed",
      query: "",
      series: null,
    };
    expect(isPlainHome(home)).toBe(true);
    expect(isPlainHome({ ...home, price: "$100 and up" })).toBe(false);
  });

  it("do nothing while the flag is off", () => {
    vi.spyOn(features, "isOn").mockImplementation((feature) => feature !== "priceEntries");
    window.history.replaceState(null, "", "/?price=100-up");
    expect(startFilters().price).toBe("Any");
  });
});
