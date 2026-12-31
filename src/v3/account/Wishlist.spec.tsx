import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

const show = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Wishlist />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const shown = () => screen.queryAllByRole("article").map((card) => within(card).getByRole("heading").textContent);
const chip = (name: RegExp) => screen.findByRole("button", { name });

it("writes the wishlist's total with a comma between thousands", async () => {
  saved = [product("a", { priceCents: 120000 }), product("b", { priceCents: 3450 })];
  show();
  expect(await screen.findByText("Wishlist total: $1,234.50")).toBeTruthy();
});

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

describe("notes on the wishlist", () => {
  let notes: Record<string, string>;
  let refusal: string | null;
  const note = (id: string) => (notes[id] ? { id: `n-${id}`, productId: id, body: notes[id] } : null);
  beforeEach(() => {
    saved = [product("a"), product("b")];
    notes = { b: "For Ren's birthday" };
    refusal = null;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === "/wishlist") return { items: saved };
      if (path.startsWith("/notes?productId=")) return { success: true, note: note(path.slice("/notes?productId=".length)) };
      if (refusal) throw new Error(refusal);
      if (init?.method === "DELETE") {
        delete notes[path.slice("/notes/".length)];
        return { success: true };
      }
      const sent = JSON.parse(String(init?.body)) as { productId: string; note: string };
      notes[sent.productId] = sent.note;
      return { success: true, note: note(sent.productId) };
    });
  });
  const button = (name: string) => screen.findByRole("button", { name });
  const type = (text: string) => fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: text } });

  it("offers to add one where there is none, and saves it", async () => {
    show();
    fireEvent.click(await button("Add a note"));
    screen.getByText("Your note on Figure a");
    screen.getByText("Only you can see it.");
    type("  Ask about the box  ");
    fireEvent.click(await button("Save note"));
    await screen.findByText("Note saved");
    expect(notes.a).toBe("Ask about the box");
    expect(screen.getAllByRole("button", { name: "View note" })).toHaveLength(2);
  });

  it("shows, edits and deletes the one that is there", async () => {
    show();
    fireEvent.click(await button("View note"));
    screen.getByText("For Ren's birthday");
    fireEvent.click(await button("Edit"));
    expect((screen.getByLabelText(/^Note/) as HTMLTextAreaElement).value).toBe("For Ren's birthday"); // not an empty box over it
    type("For Aki");
    fireEvent.click(await button("Save note"));
    await screen.findByText("Note saved");
    expect(notes.b).toBe("For Aki");
    fireEvent.click(await button("View note"));
    fireEvent.click(await button("Delete"));
    await screen.findByText("Note deleted");
    expect(notes).toEqual({});
    expect(screen.queryByRole("button", { name: "View note" })).toBeNull();
  });

  it("keeps what was typed, with the reason, when the server refuses", async () => {
    refusal = "Notes are not open yet.";
    show();
    fireEvent.click(await button("Add a note"));
    type("Kept");
    fireEvent.click(await button("Save note"));
    await screen.findByText("Notes are not open yet.");
    expect((screen.getByLabelText(/^Note/) as HTMLTextAreaElement).value).toBe("Kept");
  });

  it("never shows one shopper's note to the next one on the same computer", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    show(client);
    await button("View note");
    cleanup();
    notes = {};
    vi.mocked(getSession).mockReturnValue({ user: { id: "u2", email: "other@example.com" } } as Session);
    show(client);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Add a note" })).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "View note" })).toBeNull();
  });

  it("are not asked for or offered while the flag is off", async () => {
    vi.spyOn(features, "isOn").mockImplementation((f) => f !== "wishlistNotes");
    show();
    await screen.findAllByRole("article");
    expect(screen.queryByRole("button", { name: /note/i })).toBeNull();
    expect(vi.mocked(api).mock.calls.some(([path]) => path.startsWith("/notes"))).toBe(false);
  });
});
