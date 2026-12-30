import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, getSession, type Session } from "@/lib/api";
import type { Product } from "../types";
import SharedWishlist from "./SharedWishlist";
import { MAX_SHARED, sharedIds, wishlistLink } from "./shareLink";

vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: vi.fn(),
  getSession: vi.fn(),
  completeOAuthRedirect: vi.fn(async () => undefined),
  authProviders: vi.fn(async () => ({ password: true, google: false, discord: false })),
}));

const product = (id: string): Product => ({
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
});

const calls = () => vi.mocked(api).mock.calls.map(([path, init]) => [init?.method ?? "GET", path] as const);
let failing: boolean;
beforeEach(() => {
  localStorage.clear();
  failing = false;
  vi.mocked(getSession).mockReturnValue(null);
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === "/wishlist") return { items: [product("a")] };
    if (path.startsWith("/products?")) {
      if (failing) throw new Error("The server is asleep.");
      return { items: [product("a"), product("b")], total: 2 };
    }
    return {};
  });
});
afterEach(cleanup);

const open = (search: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/wishlist/shared${search}`]}>
        <SharedWishlist />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const signIn = () => vi.mocked(getSession).mockReturnValue({ user: { id: "u2", email: "friend@example.com" } } as Session);

describe("a shared wishlist", () => {
  it("opens for a visitor who is not signed in, from the public product list only", async () => {
    open("?access=view&ids=a,b");
    await screen.findByText("2 items shared with you");
    const asked = calls().map(([, path]) => path);
    expect(asked.filter((path) => path.startsWith("/products?")).every((path) => path.includes("ids=a%2Cb"))).toBe(true);
    expect(asked.some((path) => path.startsWith("/wishlist") || path.startsWith("/notes") || path.startsWith("/account"))).toBe(false);
    expect(screen.queryByRole("button", { name: "Save all to my wishlist" })).toBeNull();
  });

  it("asks for a sign-in first when it was shared with people who sign in", async () => {
    open("?access=members&ids=a,b");
    await screen.findByText("Sign in to open this list");
    expect(calls().some(([, path]) => path.startsWith("/products?"))).toBe(false);
  });

  it("lets a signed-in visitor save what they don't have yet, to their own list", async () => {
    signIn();
    open("?access=members&ids=a,b");
    const save = await screen.findByRole("button", { name: "Save all to my wishlist" });
    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(save);
    await screen.findByText("Saved 1 to your wishlist");
    expect(vi.mocked(api)).toHaveBeenCalledWith("/wishlist", { method: "POST", body: JSON.stringify({ squareItemId: "b" }) });
    expect(calls().filter(([method]) => method === "POST")).toHaveLength(1);
  });

  it("reads a long list to its end, and stops when a page fails", async () => {
    signIn();
    let page = 0;
    vi.mocked(api).mockImplementation(async (path) => {
      if (!path.startsWith("/products?")) return { items: [] };
      page++;
      if (page === 3) throw new Error("The server is asleep.");
      return { items: [product(`p${page}`)], total: 4, cursor: `c${page}` };
    });
    open("?access=members&ids=p1,p2,p3,p4");
    await screen.findByText("The server is asleep.");
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect((screen.getByRole("button", { name: "Save all to my wishlist" }) as HTMLButtonElement).disabled).toBe(true);
    await new Promise((done) => setTimeout(done, 100));
    expect(page).toBe(3);
  });

  it("says so for a link without a list, and offers Retry when the shop does not answer", async () => {
    open("?access=view");
    screen.getByText("This link has no list in it");
    cleanup();
    failing = true;
    open("?access=view&ids=a");
    await screen.findByText("The server is asleep.");
    expect(screen.queryByText("These items are no longer available.")).toBeNull();
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("2 items shared with you");
  });
});

describe("the link", () => {
  it("is read back as it was written, each id once and never more than it may hold", () => {
    const ids = Array.from({ length: MAX_SHARED + 20 }, (_, i) => `ID ${i}`);
    const link = new URL(wishlistLink("https://shop.test", "view", ids));
    expect(link.pathname).toBe("/wishlist/shared");
    expect([...link.searchParams.keys()]).toEqual(["access", "ids"]);
    expect(sharedIds(link.searchParams.get("ids"))).toEqual(ids.slice(0, MAX_SHARED));
    expect(sharedIds(" a,,b, a ")).toEqual(["a", "b"]);
    expect(sharedIds(null)).toEqual([]);
  });
});
