import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { ALL, DEFAULT_AVAIL, useProducts, type Filters } from "./data";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const FILTERS: Filters = {
  nav: "Figures",
  category: ALL,
  categoryId: null,
  avail: DEFAULT_AVAIL,
  price: "Any",
  sort: "new",
  query: "",
  series: null,
};
const WAIT = { timeout: 10_000 };
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
const calls = () => vi.mocked(api).mock.calls.length;

/** The shop's list with this many pages loaded, a minute after the last one came. */
async function loaded(pages: number) {
  const hook = renderHook((filters: Filters) => useProducts(filters, null), { wrapper, initialProps: FILTERS });
  await waitFor(() => expect(hook.result.current.items).toHaveLength(1), WAIT);
  for (let n = 2; n <= pages; n++) {
    act(() => hook.result.current.loadMore());
    await waitFor(() => expect(hook.result.current.items).toHaveLength(n), WAIT);
  }
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
  return hook;
}
/** Leaving the tab and coming back to it, and time for a request to start. */
const comeBack = () =>
  act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

beforeEach(() => {
  queryClient.clear();
  vi.mocked(api).mockImplementation(((path: string) => {
    const page = Number(new URLSearchParams(path.split("?")[1]).get("cursor") ?? 1);
    return Promise.resolve({ items: [{ id: `p${page}` }], total: 9, cursor: String(page + 1) });
  }) as typeof api);
});
afterEach(() => {
  focusManager.setFocused(undefined);
  cleanup();
  queryClient.clear();
  vi.mocked(api).mockReset();
});

it("refreshes a list of one page when the shopper comes back to the tab", async () => {
  await loaded(1);
  const before = calls();
  await comeBack();
  expect(calls()).toBe(before + 1);
});

it("does not load every page again when the shopper comes back to a longer list", async () => {
  const { result } = await loaded(3);
  const before = calls();
  await comeBack();
  expect(calls()).toBe(before);
  expect(result.current.items.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
});

it("still asks when told to try again and when the filters change", async () => {
  const { result, rerender } = await loaded(2);
  const before = calls();
  await act(async () => result.current.retry());
  await waitFor(() => expect(calls()).toBe(before + 2), WAIT);

  rerender({ ...FILTERS, sort: "price_asc" });
  await waitFor(() => expect(vi.mocked(api).mock.lastCall![0]).toContain("sort=price_asc"), WAIT);
  await waitFor(() => expect(result.current.items).toHaveLength(1), WAIT);
});
