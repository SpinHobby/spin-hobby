import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { SortProductsDialog, StandardTreeDialog } from "./CategorySorting";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const flash = vi.fn();
/** A new object every time, as when the admin renders again for a toast. */
const ctx = () => ({ data: { categories: [{ id: "c1", parentId: null, name: "Figures", sortOrder: 0 }] }, flash }) as unknown as Ctx;
const suggestion = (id: string) => ({
  id,
  name: `Figure ${id}`,
  image: null,
  squareCategory: null,
  currentCategoryId: null,
  suggestedCategoryId: "c1",
  choices: [],
  reason: null,
});
const row = (id: string) => screen.findByRole<HTMLInputElement>("checkbox", { name: `Apply to Figure ${id}` });
const dialog = () => <SortProductsDialog ctx={ctx()} onClose={vi.fn()} onApplied={vi.fn()} />;
/** Lets anything a render set going happen. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("sorting products into categories", () => {
  it("keeps what was unticked when the admin renders again", async () => {
    vi.mocked(api).mockResolvedValue({ items: [suggestion("a"), suggestion("b")] });
    const { rerender } = render(dialog());
    fireEvent.click(await row("a"));
    rerender(dialog());
    await settle();
    expect(api).toHaveBeenCalledTimes(1);
    expect((await row("a")).checked).toBe(false);
    expect((await row("b")).checked).toBe(true);
  });

  it("asks once when the request fails, and again only when told to", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("It timed out"));
    const { rerender } = render(dialog());
    expect((await screen.findByRole("alert")).textContent).toContain("It timed out");
    rerender(dialog());
    await settle();
    expect(api).toHaveBeenCalledTimes(1);
    vi.mocked(api).mockResolvedValue({ items: [suggestion("a")] });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await row("a");
    expect(api).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reads the list again after Apply", async () => {
    vi.mocked(api).mockResolvedValueOnce({ items: [suggestion("a"), suggestion("b")] });
    render(dialog());
    fireEvent.click(await row("a"));
    vi.mocked(api)
      .mockResolvedValueOnce({ updated: 1 })
      .mockResolvedValueOnce({ items: [suggestion("a")] });
    fireEvent.click(screen.getByRole("button", { name: /^Put 1 product/ }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
    expect(JSON.parse(String(vi.mocked(api).mock.calls[1][1]?.body))).toEqual({ assignments: [{ id: "b", categoryId: "c1" }] });
    expect((await row("a")).checked).toBe(true);
  });

  it("leaves out an answer to a question that has changed since", async () => {
    let answerFirst!: (r: unknown) => void;
    vi.mocked(api)
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce({ items: [suggestion("b")] });
    render(dialog());
    fireEvent.click(screen.getByLabelText(/^Also re-sort/));
    await row("b");
    answerFirst({ items: [suggestion("a")] });
    await settle();
    expect(screen.queryByText("Figure a")).toBeNull();
    expect(vi.mocked(api).mock.calls.map(([path]) => path)).toEqual([
      "/admin/categories/suggestions",
      "/admin/categories/suggestions?all=1",
    ]);
  });
});

it("reads the standard categories once, however often the admin renders", async () => {
  vi.mocked(api).mockResolvedValue({ tree: [{ name: "Figures", exists: false, children: [] }] });
  const tree = () => <StandardTreeDialog ctx={ctx()} onClose={vi.fn()} onAdded={vi.fn()} />;
  const { rerender } = render(tree());
  await screen.findByText("Figures");
  rerender(tree());
  await settle();
  expect(api).toHaveBeenCalledTimes(1);
});
