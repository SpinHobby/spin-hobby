import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { RequestsScreen } from "./Requests";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const asked = {
  productId: "old",
  name: "Sold figure",
  image: null,
  status: "out",
  count: 2,
  latestAt: "2026-12-01T18:00:00.000Z",
  requests: [],
};
const listing = (id: string, name: string) => ({ id, name, images: [] });
/** What the shop's search answers, by the text typed. */
let search: (q: string) => Promise<{ items: unknown[] }>;
const searches = () =>
  vi
    .mocked(api)
    .mock.calls.map(([path]) => String(path))
    .filter((path) => path.startsWith("/products?"));

beforeEach(() => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.mocked(api).mockImplementation((async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") return { sent: 2 };
    if (path.startsWith("/products?")) return search(new URLSearchParams(path.split("?")[1]).get("q")!);
    return { items: [asked] };
  }) as typeof api);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const show = async () => {
  render(<RequestsScreen ctx={{ data: { products: [] }, flash: vi.fn() } as unknown as Ctx} />);
  await screen.findByText("Sold figure");
};
const find = (text: string) => fireEvent.change(screen.getByLabelText("Find a listing in stock"), { target: { value: text } });
const weHaveOne = () => screen.getByRole<HTMLButtonElement>("button", { name: /^We have one/ });

describe("answering a request with another listing", () => {
  it("finds any product that can be bought now, and sends the one picked", async () => {
    search = async () => ({ items: [listing("old", "Sold figure again"), listing("new", "Ordinary figure")] });
    await show();
    expect(weHaveOne().disabled).toBe(true);
    find("figure & more");
    expect(screen.getByText("Searching…")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Ordinary figure" }));
    expect(searches()).toEqual(["/products?q=figure%20%26%20more&status=in,low,pre&limit=7"]);
    expect(weHaveOne().disabled).toBe(false);
    fireEvent.click(weHaveOne());
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/admin/requests/old/answer", {
        method: "POST",
        body: JSON.stringify({ found: true, message: null, buyProductId: "new" }),
      }),
    );
  });

  it("does not offer the item that was asked for", async () => {
    search = async () => ({ items: [listing("old", "Sold figure again")] });
    await show();
    find("sold");
    await screen.findByText("No listing in stock matches.");
    expect(screen.queryByRole("button", { name: "Sold figure again" })).toBeNull();
  });

  it("ignores a slow answer to text that has changed since", async () => {
    let answerFirst!: (r: { items: unknown[] }) => void;
    search = (q) =>
      q === "miku" ? new Promise((resolve) => (answerFirst = resolve)) : Promise.resolve({ items: [listing("rem", "Rem figure")] });
    await show();
    find("miku");
    await waitFor(() => expect(searches()).toHaveLength(1));
    find("rem");
    await screen.findByRole("button", { name: "Rem figure" });
    answerFirst({ items: [listing("miku", "Miku figure")] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button", { name: "Miku figure" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rem figure" })).toBeTruthy();
  });

  it("says the search did not work, rather than that nothing matches", async () => {
    search = async () => Promise.reject(new Error("down"));
    await show();
    find("figure");
    await screen.findByText(/The search did not work/);
    expect(screen.queryByText("No listing in stock matches.")).toBeNull();
  });
});
