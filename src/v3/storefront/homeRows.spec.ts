import { createElement, type ReactNode } from "react";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "../../lib/api";
import * as features from "../../features";
import type { Product } from "../types";
import type { HomeData } from "./data";
import { heldFrom, useHomeRows, withoutRepeats } from "./homeRows";
import { DEFAULT_LAYOUT, homeSections, type LayoutSection } from "./layout";

const items = (...ids: number[]) => ids.map((id) => ({ id: `p${id}` }) as Product);
const range = (from: number, count: number) => items(...Array.from({ length: count }, (_, i) => from + i));
const ids = (list: Product[]) => list.map((p) => Number(p.id.slice(1)));
const found = { preorders: items(), ranking: items(), arrived: items(), under35: items(), fresh: items() };
const ORDER: LayoutSection[] = ["hero", "preorders", "lists", "under35", "fresh", "shop"];
const section = (id: LayoutSection, visible = true) => ({ id, visible });

describe("withoutRepeats", () => {
  it("keeps a product in the row that comes first on the page", () => {
    const lists = { ...found, preorders: items(1, 2), ranking: items(2, 3), under35: items(3, 4, 5, 6, 7), fresh: items(7, 8, 9, 10, 11) };
    const rows = withoutRepeats(ORDER, lists);
    expect(ids(rows.preorders)).toEqual([1, 2]);
    expect(ids(rows.ranking)).toEqual([3]);
    expect(ids(rows.under35)).toEqual([4, 5, 6, 7]);
    expect(ids(rows.fresh)).toEqual([8, 9, 10, 11]);
  });

  it("follows the owner's order when the blocks are moved", () => {
    const lists = { ...found, ranking: items(2, 3), under35: items(3, 4, 5, 6, 7), fresh: items(3, 7, 8, 9, 10) };
    const rows = withoutRepeats(["fresh", "under35", "lists"], lists);
    expect(ids(rows.fresh)).toEqual([3, 7, 8, 9, 10]);
    expect(rows.under35).toEqual([]); // 4, 5 and 6 are left, fewer than four
    expect(ids(rows.ranking)).toEqual([2]);
  });

  it("lists the newest items once, above the series tiles, in the default layout", () => {
    const order = homeSections(DEFAULT_LAYOUT.sections).map((s) => s.id);
    expect(order.indexOf("fresh")).toBeLessThan(order.indexOf("series"));
    const rows = withoutRepeats(order, { ...found, arrived: range(1, 5), under35: range(3, 8), fresh: range(1, 5) });
    expect(ids(rows.fresh)).toEqual([1, 2, 3, 4, 5]);
    expect(rows.arrived).toEqual([]);
    expect(ids(rows.under35)).toEqual([6, 7, 8, 9, 10]);
  });

  it("shows Just arrived only when Added this week does not", () => {
    const lists = { ...found, arrived: items(1, 2, 3, 4, 5) };
    expect(withoutRepeats(ORDER, { ...lists, fresh: range(1, 12) }).arrived).toEqual([]);
    const few = withoutRepeats(ORDER, { ...lists, fresh: items(1, 2, 3) });
    expect(few.fresh).toEqual([]);
    expect(ids(few.arrived)).toEqual([1, 2, 3, 4, 5]);
  });

  it("falls back to Just arrived when repeats leave Added this week too short", () => {
    const rows = withoutRepeats(ORDER, { ...found, ranking: items(1, 2), arrived: items(1, 2, 3, 4, 5), fresh: items(1, 2, 3, 4, 5) });
    expect(rows.fresh).toEqual([]);
    expect(ids(rows.arrived)).toEqual([3, 4, 5]);
  });

  it("shows Just arrived when the owner hides Added this week", () => {
    const rows = withoutRepeats(["lists", "shop"], { ...found, arrived: items(1, 2), fresh: range(1, 12) });
    expect(ids(rows.arrived)).toEqual([1, 2]);
    expect(rows.fresh).toEqual([]);
  });

  it("fills a row up to 12 from what is left, and a hidden row takes nothing from the others", () => {
    const rows = withoutRepeats(ORDER, { ...found, ranking: range(1, 5), under35: range(1, 36), fresh: range(18, 3) });
    expect(ids(rows.under35)).toEqual(ids(range(6, 12)));
    const short = withoutRepeats(ORDER, { ...found, under35: items(1, 2, 3), fresh: items(1, 2, 3, 4) });
    expect(short.under35).toEqual([]);
    expect(ids(short.fresh)).toEqual([1, 2, 3, 4]);
  });
});

describe("heldFrom", () => {
  it("is the first visible block that can still change", () => {
    expect(heldFrom([section("hero"), section("lists", false), section("under35"), section("fresh")])).toBe(2);
    expect(heldFrom([section("hero"), section("shop")])).toBe(-1);
  });
});

describe("useHomeRows", () => {
  afterEach(cleanup);
  const SECTIONS = ORDER.map((id) => section(id));
  const home = { preorders: [], ranking: items(1, 2), newInStock: items(20, 21) } as unknown as HomeData;
  const buyable = (list: Product[]) => list.map((p): Product => ({ ...p, status: "in", priceCents: 1000 }));
  const queryOf = (path: string) => new URLSearchParams(path.split("?")[1]);

  /** Answers the Under $35 row and "Added this week" (the last 7 days, or 14). */
  const answer = (under35: Product[], week: Product[], twoWeeks = week) =>
    vi.spyOn(api, "api").mockImplementation((path: string) => {
      const q = queryOf(path);
      const list = q.has("max") ? under35 : q.get("since") === "7" ? week : twoWeeks;
      return Promise.resolve({ items: buyable(list) }) as never;
    });
  const show = (on = true) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    return renderHook(() => useHomeRows(on, home, SECTIONS), { wrapper }).result;
  };

  it("waits for the rows that decide the others, then has no product twice", async () => {
    const calls = answer(range(1, 8), range(8, 7));
    const rows = show();
    expect(rows.current.waiting).toBe(true);
    expect(rows.current.arrived).toEqual([]);
    await waitFor(() => expect(rows.current.waiting).toBe(false));
    expect(ids(rows.current.ranking)).toEqual([1, 2]);
    expect(ids(rows.current.under35)).toEqual(ids(range(3, 6)));
    expect(ids(rows.current.fresh)).toEqual(ids(range(9, 6)));
    expect(rows.current.arrived).toEqual([]);
    // more than the 12 shown, so a row is still full once its repeats are gone
    for (const [path] of calls.mock.calls) expect(Number(queryOf(path).get("limit"))).toBeGreaterThan(12);
  });

  it("shows Just arrived when Added this week cannot be read", async () => {
    vi.spyOn(api, "api").mockRejectedValue(new Error("down"));
    const rows = show();
    await waitFor(() => expect(rows.current.waiting).toBe(false));
    expect(ids(rows.current.arrived)).toEqual([20, 21]);
  });

  it("looks two weeks back when the week has fewer than four", async () => {
    answer([], range(30, 3), range(30, 5));
    const rows = show();
    await waitFor(() => expect(ids(rows.current.fresh)).toEqual(ids(range(30, 5))));
    expect(rows.current.freshWide).toBe(true);
  });

  it("asks for nothing away from the home page", () => {
    const calls = answer([], []);
    expect(show(false).current.waiting).toBe(false);
    expect(calls).not.toHaveBeenCalled();
  });

  it("leaves every row as it is while the flag is off", async () => {
    vi.spyOn(features, "isOn").mockImplementation((feature) => feature !== "priceEntries");
    const calls = answer(range(1, 8), range(8, 7));
    const rows = show();
    expect(rows.current.waiting).toBe(false);
    expect(ids(rows.current.arrived)).toEqual([20, 21]);
    await waitFor(() => {
      expect(ids(rows.current.under35)).toEqual(ids(range(1, 8)));
      expect(ids(rows.current.fresh)).toEqual(ids(range(8, 7)));
    });
    expect(ids(rows.current.arrived)).toEqual([20, 21]);
    for (const [path] of calls.mock.calls) expect(queryOf(path).get("limit")).toBe("12");
  });
});
