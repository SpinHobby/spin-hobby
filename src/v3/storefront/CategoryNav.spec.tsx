import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildTree } from "../categoryTree";
import { CategoryNav } from "./CategoryNav";

const category = (id: string, name: string, parentId: string | null = null) => ({ id, name, parentId, sortOrder: 0 });
const tree = buildTree([category("fig", "Figures"), category("scale", "Scale Figures", "fig"), category("plush", "Plushies")]);
const totals = new Map([
  ["fig", 5],
  ["scale", 3],
  ["plush", 2],
]);

function show(selectedId: string | null = null, onSelect = vi.fn()) {
  render(
    <CategoryNav
      tree={tree}
      totals={totals}
      allCount={7}
      selectedId={selectedId}
      onSelect={onSelect}
      hrefFor={(id) => (id ? `/category/${id}` : "/")}
    />,
  );
  return { list: within(screen.getByRole("navigation", { name: "Categories" })), onSelect };
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("CategoryNav", () => {
  it("is nested lists of links, with none of an ARIA tree's roles", () => {
    const { list } = show();

    expect(list.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/",
      "/category/fig",
      "/category/scale",
      "/category/plush",
    ]);
    expect(document.querySelector('[role="tree"], [role="treeitem"], [role="group"]')).toBeNull();
  });

  it("marks only the chosen category as the current one", () => {
    const { list } = show("scale");

    const current = list.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "true");
    expect(current.map((a) => a.getAttribute("href"))).toEqual(["/category/scale"]);
  });

  it("marks All categories as the current one when none is chosen", () => {
    const { list } = show();

    expect(list.getByRole("link", { name: /All categories/ }).getAttribute("aria-current")).toBe("true");
  });

  it("says on the branch's own button whether the branch is open", () => {
    const { list } = show();
    const branch = list.getByRole("button", { name: "Figures subcategories" });
    expect(branch.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(branch);

    expect(branch.getAttribute("aria-expanded")).toBe("false");
    expect(list.queryByRole("link", { name: /Scale Figures/ })).toBeNull();
  });
});
