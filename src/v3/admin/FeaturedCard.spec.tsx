import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { FeaturedCard } from "./FeaturedCard";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const product = (id: string, frontPage: number | null) => ({ id, name: `Figure ${id}`, priceCents: 1000, images: [], frontPage });
/** The server's featured list, which a saved order changes. */
function shop(ids: string[], total = ids.length) {
  let order = ids;
  vi.mocked(api).mockImplementation((async (path: string, init?: RequestInit) => {
    if (init?.method === "PUT") order = (JSON.parse(String(init.body)) as { ids: string[] }).ids;
    else if (!path.startsWith("/admin/catalog?")) throw new Error(`not asked for: ${path}`);
    return { items: order.map((id, i) => product(id, i + 1)), total };
  }) as typeof api);
}
const names = () => screen.getAllByText(/^Figure /).map((el) => el.textContent);
const saves = () => vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "PUT");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Homepage > Featured products", () => {
  it("asks for every featured product in home page order, and a move sends them all", async () => {
    shop(["a", "b", "c"]);
    render(<FeaturedCard flash={vi.fn()} />);
    await screen.findByText("Figure a");
    const query = new URLSearchParams(String(vi.mocked(api).mock.calls[0][0]).split("?")[1]);
    expect(Object.fromEntries(query)).toMatchObject({ featured: "1", sort: "front", dir: "asc", limit: "200" });

    fireEvent.click(screen.getByRole("button", { name: "Move Figure c up" }));
    expect(names()).toEqual(["Figure a", "Figure c", "Figure b"]);
    // no second move while the first is being saved
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Move Figure c up" }).disabled).toBe(true);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Move Figure c up" }).disabled).toBe(false));
    expect(saves().map(([path, init]) => [path, JSON.parse(String(init?.body))])).toEqual([
      ["/admin/products/front-page-order", { ids: ["a", "c", "b"] }],
    ]);
    expect(names()).toEqual(["Figure a", "Figure c", "Figure b"]);
  });

  it("has no arrows when some featured products are not listed", async () => {
    shop(["a", "b"], 3);
    render(<FeaturedCard flash={vi.fn()} />);
    await screen.findByText("Figure a");
    expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
    expect(screen.getByText(/Not every featured product is listed here/)).toBeTruthy();
  });

  it("puts the order back when it could not be saved", async () => {
    shop(["a", "b"]);
    const flash = vi.fn();
    render(<FeaturedCard flash={flash} />);
    await screen.findByText("Figure a");
    vi.mocked(api).mockRejectedValueOnce(new Error("Try later"));
    fireEvent.click(screen.getByRole("button", { name: "Move Figure b up" }));
    await waitFor(() => expect(flash).toHaveBeenCalledWith("Try later"));
    expect(names()).toEqual(["Figure a", "Figure b"]);
  });

  it("reads the list again after a refused order, so the next move sends what the shop has now", async () => {
    shop(["a", "b", "c"]);
    render(<FeaturedCard flash={vi.fn()} />);
    await screen.findByText("Figure a");
    shop(["a", "c"]);
    vi.mocked(api).mockRejectedValueOnce(new Error("A product is no longer listed"));
    fireEvent.click(screen.getByRole("button", { name: "Move Figure c up" }));
    await waitFor(() => expect(names()).toEqual(["Figure a", "Figure c"]));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Move Figure c up" }).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Move Figure c up" }));
    await waitFor(() => expect(names()).toEqual(["Figure c", "Figure a"]));
    expect(JSON.parse(String(saves().at(-1)?.[1]?.body))).toEqual({ ids: ["c", "a"] });
  });

  it("never says there are none while loading or after an error", async () => {
    vi.mocked(api).mockRejectedValue(new Error("down"));
    render(<FeaturedCard flash={vi.fn()} />);
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(screen.queryByText(/No featured products/)).toBeNull();
    await screen.findByRole("alert");
    expect(screen.queryByText(/No featured products/)).toBeNull();
    shop([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText(/No featured products/);
  });
});
