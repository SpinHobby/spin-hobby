import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { groupUnsized, type PackedSizes, type UnsizedProduct } from "./packedSize";
import { PackedSizeCounts } from "./PackedSizeCounts";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const product = (id: string, category: string | null, categoryId: string | null = null): UnsizedProduct => ({
  id,
  name: `Item ${id}`,
  category,
  categoryId,
  imageUrl: null,
  priceCents: 3900,
  productType: null,
  size: { weightG: 500, lengthCm: 30, widthCm: 20, heightCm: 15 },
});
const FIGURES = { id: "figures", parentId: null, name: "Figures", products: 3 };
const SCALE = { id: "scale", parentId: "figures", name: "Scale", products: 2 };

/** A stand-in server: the products it lists lose their place once sized. */
let server: PackedSizes;
/** What was sent, except the reads of the list. */
let sent: { path: string; body: unknown }[];
let refuse: string | null;
const drop = (gone: (p: UnsizedProduct) => boolean) => {
  const usingDefault = server.usingDefault.filter((p) => !gone(p));
  server = { ...server, usingDefault, counts: { ...server.counts, shop: usingDefault.length } };
};

beforeEach(() => {
  sent = [];
  refuse = null;
  const usingDefault = [
    product("a", "Scale", "scale"),
    product("b", "Scale", "scale"),
    product("SQ9", "Figures", "figures"),
    product("d", "Badges"),
    product("e", null),
  ];
  server = { total: 9, counts: { product: 1, category: 3, shop: 5 }, usingDefault, categories: [FIGURES, SCALE] };
  vi.mocked(api).mockImplementation(async (path: string, init?: RequestInit) => {
    if (!init) return structuredClone(server) as never;
    const body = JSON.parse(init.body as string);
    sent.push({ path, body });
    if (refuse) throw new Error(refuse);
    if (path === "/admin/shipping/packed-sizes") drop((p) => body.items.some((i: { id: string }) => i.id === p.id));
    else {
      drop((p) => p.categoryId === "scale");
      server = { ...server, categories: [{ ...FIGURES, products: 1 }] };
    }
    return { success: true } as never;
  });
});
afterEach(cleanup);

const open = async (onCategorySized = vi.fn()) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PackedSizeCounts onCategorySized={onCategorySized} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Fill in missing sizes" }));
};
const box = (part: string, of: string) => screen.getByRole<HTMLInputElement>("textbox", { name: `${part}, ${of}` });
const type = (part: string, of: string, value: string) => fireEvent.change(box(part, of), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** The button at the bottom; the one at the top is a cross with the same name. */
const pressClose = () => fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);

describe("grouping", () => {
  it("puts the category that covers most first, parents included, and keeps Square's own categories apart", () => {
    expect(
      groupUnsized(server.usingDefault, server.categories!).map((g) => [g.label, g.category?.products ?? null, g.products.length]),
    ).toEqual([
      ["Figures", 3, 1],
      ["Figures > Scale", 2, 2],
      ["Badges", null, 1],
      ["No category", null, 1],
    ]);
  });
});

describe("filling in packed sizes", () => {
  it("fills in nothing itself, and explains a category that can't hold a size", async () => {
    await open();
    for (const input of screen.getAllByRole<HTMLInputElement>("textbox")) expect(input.value).toBe("");
    within(screen.getByRole("region", { name: "Badges" })).getByText(/Only Square's category/);
    within(screen.getByRole("region", { name: "No category" })).getByText(/No category to give a size to/);
    within(screen.getByRole("region", { name: "Figures" })).getByText(/Set a size for all 3 in Figures/);
  });

  it("applies one size to the ticked products, saves them in one request and lowers the count", async () => {
    await open();
    type("Height in cm", "Item d", "7");
    fireEvent.click(screen.getByRole("checkbox", { name: "Tick all 2 in Figures > Scale" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Tick Item d" }));
    type("Weight in grams", "the ticked products", "1200");
    press("Apply to ticked");
    expect(box("Weight in grams", "Item b").value).toBe("1200");
    expect(box("Height in cm", "Item d").value).toBe("7"); // a blank part changes nothing
    expect(box("Weight in grams", "Item SQ9").value).toBe("");
    expect(sent).toEqual([]);
    screen.getByText("Not saved yet: 3");

    press("Save 3 products");
    await screen.findByText("Saved the size of 3 products.");
    const size = { weightG: 1200, lengthCm: null, widthCm: null, heightCm: null };
    expect(sent).toHaveLength(1);
    expect(sent[0].path).toBe("/admin/shipping/packed-sizes");
    expect((sent[0].body as { items: unknown[] }).items).toHaveLength(3);
    expect((sent[0].body as { items: unknown[] }).items).toEqual(
      expect.arrayContaining([
        { id: "a", ...size },
        { id: "b", ...size },
        { id: "d", ...size, heightCm: 7 },
      ]),
    );
    screen.getByRole("dialog", { name: "Products without a packed size · 2" });
    screen.getByText("Nothing unsaved");
  });

  it("saves a category's size, and keeps what was typed for a product it covered", async () => {
    const onCategorySized = vi.fn();
    await open(onCategorySized);
    type("Weight in grams", "Item a", "2000");
    type("Weight in grams", "Figures > Scale", "900");
    fireEvent.click(within(screen.getByRole("region", { name: "Figures > Scale" })).getByRole("button", { name: "Save category" }));
    await screen.findByText("Saved the size of Figures > Scale.");
    const size = { parcelWeightG: 900, parcelLengthCm: null, parcelWidthCm: null, parcelHeightCm: null };
    expect(sent).toEqual([{ path: "/admin/categories/scale", body: size }]);
    expect(onCategorySized).toHaveBeenCalledWith("scale", size);
    const since = screen.getByRole("region", { name: "These have a size now" });
    expect(within(since).getByRole<HTMLInputElement>("textbox", { name: "Weight in grams, Item a" }).value).toBe("2000");
    // seen and still wanted: saved
    press("Save 1 product");
    await screen.findByText("Saved the size of 1 product.");
    expect(sent[1].path).toBe("/admin/shipping/packed-sizes");
  });

  it("keeps the typing when a save fails, and names the product instead of its id", async () => {
    await open();
    type("Weight in grams", "Item SQ9", "300");
    refuse = "Product not found: SQ9. Nothing was saved.";
    press("Save 1 product");
    await screen.findByText("Product not found: Item SQ9. Nothing was saved.");
    expect(box("Weight in grams", "Item SQ9").value).toBe("300");
    await waitFor(() => expect(screen.getByRole("button", { name: "Save 1 product" })).toHaveProperty("disabled", false));
  });

  it("does not replace a size given elsewhere until staff have seen it", async () => {
    await open();
    type("Weight in grams", "Item d", "300");
    drop((p) => p.id === "d");
    press("Save 1 product");
    await screen.findByText(/1 product got a size somewhere else/);
    expect(sent).toEqual([]);
    within(screen.getByRole("region", { name: "These have a size now" })).getByText("Item d");
  });

  it.each(["0", "1.5", "100001", "abc"])("refuses %s before sending anything", async (bad) => {
    await open();
    type("Width in cm", "Item d", bad);
    expect(box("Width in cm", "Item d").getAttribute("aria-invalid")).toBe("true");
    press("Save 1 product");
    await screen.findByText(/The wrong ones are marked in red/);
    expect(sent).toEqual([]);
  });

  it("moves down and up a column with Enter and the arrows", async () => {
    await open();
    box("Length in cm", "Item SQ9").focus();
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(document.activeElement).toBe(box("Length in cm", "Item a"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(box("Length in cm", "Item b"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(box("Length in cm", "Item a"));
  });

  it("asks before closing with something unsaved", async () => {
    await open();
    type("Weight in grams", "Item d", "300");
    pressClose();
    const ask = screen.getByRole("dialog", { name: "Close without saving?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect(box("Weight in grams", "Item d").value).toBe("300");
    type("Weight in grams", "Item d", "");
    pressClose();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before closing with a shared size typed but not applied to the ticked products", async () => {
    await open();
    type("Weight in grams", "the ticked products", "300");
    fireEvent.click(screen.getByRole("checkbox", { name: "Tick Item d" }));
    screen.getByText("Not applied to the ticked products yet");
    pressClose();
    const ask = screen.getByRole("dialog", { name: "Close without saving?" });
    within(ask).getByText("The size typed for the ticked products (1) is not applied and will be lost.");
    fireEvent.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect(box("Weight in grams", "the ticked products").value).toBe("300");
    // applied and saved: nothing left to lose, though the shared boxes keep their numbers
    press("Apply to ticked");
    press("Save 1 product");
    await screen.findByText("Saved the size of 1 product.");
    pressClose();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["Too busy.", "Saved 200 products. The other 1 was not saved: Too busy."],
    ["Product not found: n200. Nothing was saved.", "Saved 200 products. The other 1 was not saved: Product not found: Item n200."],
  ])("sends more than 200 in parts, and a part failed with %j keeps its typing and says what was saved", async (reason, shown) => {
    const usingDefault = Array.from({ length: 201 }, (_, i) => product(`n${String(i).padStart(3, "0")}`, "Badges"));
    server = { total: 201, counts: { product: 0, category: 0, shop: 201 }, usingDefault, categories: [] };
    await open();
    fireEvent.click(screen.getByRole("checkbox", { name: "Tick all 201 in Badges" }));
    type("Weight in grams", "the ticked products", "80");
    press("Apply to ticked");
    const answer = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (init && sent.length === 1) refuse = reason;
      return answer(path, init);
    });
    press("Save 201 products");
    await screen.findByText(shown);
    expect(sent.map((s) => (s.body as { items: unknown[] }).items.length)).toEqual([200, 1]);
    await screen.findByText("Not saved yet: 1");
  });
});
