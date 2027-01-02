import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import type { Product } from "../types";
import { NO_FILTERS, useProducts, useWishlist, type Filters } from "./data";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
// requests fail and are asked for again here: leave that time on a busy computer
vi.setConfig({ testTimeout: 30_000 });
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

describe("useWishlist when a guest signs in", () => {
  const KEY = "spinhobby-wishlist-v3";
  const kept = () => JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
  /** The account's list on the server, and the status each heart's request is refused with. */
  let account: string[];
  let refuse: Record<string, number>;
  let readsFailAfter: number;
  let atOnce: { now: number; most: number };
  const posted = () =>
    vi
      .mocked(api)
      .mock.calls.filter(([, init]) => init?.method === "POST")
      .map(([, init]) => (JSON.parse(String(init?.body)) as { squareItemId: string }).squareItemId);
  const onError = vi.fn();
  const signedIn = () => renderHook(() => useWishlist("u1", onError));

  beforeEach(() => {
    account = [];
    refuse = {};
    readsFailAfter = Infinity;
    atOnce = { now: 0, most: 0 };
    onError.mockReset();
    vi.mocked(api).mockImplementation((async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const id = (JSON.parse(String(init.body)) as { squareItemId: string }).squareItemId;
        atOnce.most = Math.max(atOnce.most, ++atOnce.now);
        await new Promise((done) => setTimeout(done, 1));
        atOnce.now--;
        if (refuse[id]) throw Object.assign(new Error("Refused."), { status: refuse[id] });
        account.push(id);
        return {};
      }
      if (init?.method === "DELETE") {
        account = account.filter((id) => !path.endsWith(`/${id}`));
        return {};
      }
      if (readsFailAfter-- <= 0) throw Object.assign(new Error("The server is busy."), { status: 500 });
      return { items: account.map(item) };
    }) as typeof api);
  });
  const settled = async (r: { current: ReturnType<typeof useWishlist> }) => waitFor(() => expect(r.current.loaded).toBe(true), SOON);

  it("keeps the hearts the account could not take yet, says so once, and adds only those next time", async () => {
    localStorage.setItem(KEY, JSON.stringify(["a", "b", "c"]));
    refuse = { c: 500 };
    const first = signedIn();
    await settled(first.result);
    expect(first.result.current.list).toEqual(["a", "b"]);
    expect(kept()).toEqual(["c"]);
    expect(onError.mock.calls).toEqual([["Some saved items couldn't be added to your account yet. We'll try again next time you visit."]]);
    first.unmount();

    refuse = {};
    vi.mocked(api).mockClear();
    const second = signedIn();
    await settled(second.result);
    expect(posted()).toEqual(["c"]);
    expect(second.result.current.list).toEqual(["a", "b", "c"]);
    expect(kept()).toEqual([]);
    expect(onError).toHaveBeenCalledOnce();
  });

  it("drops a heart whose product is gone, without a message", async () => {
    localStorage.setItem(KEY, JSON.stringify(["a", "gone"]));
    refuse = { gone: 400 };
    const { result } = signedIn();
    await settled(result);
    expect(result.current.list).toEqual(["a"]);
    expect(kept()).toEqual([]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("empties the browser's list once the account has every heart, asking for a few at a time", async () => {
    const many = Array.from({ length: 10 }, (_, i) => `p${i}`);
    localStorage.setItem(KEY, JSON.stringify(many));
    const { result } = signedIn();
    await settled(result);
    expect([...result.current.list].sort()).toEqual(many);
    expect(kept()).toEqual([]);
    expect(atOnce.most).toBeLessThanOrEqual(4);
  });

  it("keeps them all when the account's list cannot be read again", async () => {
    localStorage.setItem(KEY, JSON.stringify(["a", "b"]));
    readsFailAfter = 1;
    const { result } = signedIn();
    await settled(result);
    expect(kept()).toEqual(["a", "b"]);
    expect(onError.mock.calls).toEqual([["Your wishlist couldn't be loaded. Try again in a moment."]]);
  });

  it("is not still loading for a guest who signed out while it was on its way", async () => {
    const shop = renderHook(({ user }) => useWishlist(user, onError), { initialProps: { user: "u1" as string | null } });
    expect(shop.result.current.loading).toBe(true);
    shop.rerender({ user: null });
    await act(async () => {});
    expect(shop.result.current.loading).toBe(false);
  });

  it("does not bring back a kept heart that the shopper saved and then took off", async () => {
    localStorage.setItem(KEY, JSON.stringify(["a"]));
    refuse = { a: 429 };
    const first = signedIn();
    await settled(first.result);
    expect(kept()).toEqual(["a"]);

    // refused once more: the heart is still kept for next time
    await act(async () => first.result.current.toggle(item("a")));
    await waitFor(() => expect(first.result.current.list).toEqual([]), SOON);
    expect(kept()).toEqual(["a"]);

    refuse = {};
    await act(async () => first.result.current.toggle(item("a")));
    await waitFor(() => expect(kept()).toEqual([]), SOON);
    await act(async () => first.result.current.toggle(item("a")));
    await waitFor(() => expect(account).toEqual([]), SOON);
    first.unmount();

    vi.mocked(api).mockClear();
    const second = signedIn();
    await settled(second.result);
    expect(posted()).toEqual([]);
  });
});
