import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import type { Product } from "../types";
import { NO_FILTERS, useProducts, type Filters } from "./data";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
const SOON = { timeout: 10_000 };
const item = (id: string) => ({ id, name: id }) as Product;
const busy = () => Promise.reject(Object.assign(new Error("The server is busy."), { status: 500 }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.mocked(api).mockReset();
});

describe("useProducts when a request fails", () => {
  /** Which requests fail, by whether they ask for the first page or the next one. */
  let down: { first: boolean; next: boolean };
  beforeEach(() => {
    down = { first: false, next: false };
    vi.mocked(api).mockImplementation(((path: string) => {
      const next = path.includes("cursor=");
      if (next ? down.next : down.first) return busy();
      return Promise.resolve(next ? { items: [item("b")], total: 2 } : { items: [item("a")], total: 2, cursor: "2" });
    }) as typeof api);
  });
  const list = () => renderHook((f: Filters) => useProducts(f, null), { wrapper, initialProps: NO_FILTERS });
  const names = (r: { current: ReturnType<typeof useProducts> }) => r.current.items.map((p) => p.id);

  it("keeps the products on screen when the next page fails, and asks for that page again", async () => {
    const { result } = list();
    await waitFor(() => expect(names(result)).toEqual(["a"]), SOON);
    down.next = true;
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.moreError).toBe("The server is busy."), SOON);
    expect(names(result)).toEqual(["a"]);
    expect(result.current.error).toBeNull();
    down.next = false;
    act(() => result.current.loadMore());
    await waitFor(() => expect(names(result)).toEqual(["a", "b"]), SOON);
    expect(result.current.moreError).toBeNull();
  });

  it("says nothing of a quiet refresh that fails", async () => {
    const { result } = list();
    await waitFor(() => expect(names(result)).toEqual(["a"]), SOON);
    down.first = true;
    await act(() => queryClient.refetchQueries({ queryKey: ["products", "list"] }));
    await waitFor(
      () => expect(queryClient.getQueryCache().findAll({ queryKey: ["products", "list"] })[0].state.status).toBe("error"),
      SOON,
    );
    expect(names(result)).toEqual(["a"]);
    expect(result.current).toMatchObject({ error: null, moreError: null, loading: false });
  });

  it("gives the error of a first load, and of new filters", async () => {
    down.first = true;
    const { result, rerender } = list();
    await waitFor(() => expect(result.current.error).toBe("The server is busy."), SOON);
    down.first = false;
    act(() => result.current.retry());
    await waitFor(() => expect(names(result)).toEqual(["a"]), SOON);
    expect(result.current.error).toBeNull();
    down.first = true;
    rerender({ ...NO_FILTERS, query: "miku" });
    await waitFor(() => expect(result.current.error).toBe("The server is busy."), SOON);
  });
});
