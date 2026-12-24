import { compileString } from "sass";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import type { Product } from "../types";
import { Fresh } from "./Fresh";
import type { CardActions } from "./ProductViews";

vi.mock("./ProductViews", () => ({ ProductCard: ({ p }: { p: Product }) => <span>{p.id}</span> }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

const items = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}` }) as Product);
const show = (count: number, onOpen = vi.fn()) => {
  const { container } = render(<Fresh a={{} as CardActions} items={items(count)} wide={false} onOpen={onOpen} />);
  return { container, onOpen };
};

describe("Added this week", () => {
  it("links to all new arrivals, and leaves a new-tab click to the browser", () => {
    const { onOpen } = show(4);
    const link = screen.getByRole("link", { name: /See all new arrivals/ });
    expect(link.getAttribute("href")).toBe("/new-arrivals");
    // stops the test page from following the link the row leaves alone
    link.parentElement!.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link, { ctrlKey: true });
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledWith("/new-arrivals");
  });

  it("is nothing at all without items", () => {
    expect(show(0).container.innerHTML).toBe("");
  });

  it("is the plain sideways row while the flag is off", () => {
    vi.spyOn(features, "isOn").mockImplementation((feature) => feature !== "denseHome");
    const { container } = show(4);
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector("section")!.className).toBe("sf-fresh");
    expect(container.querySelector(".sf-pre-row")!.className).toBe("ui-scrollrow__track sf-pre-row");
  });
});

/** The cards shown and the cards a row, for `count` cards at `columns` a row, from the real style rule. */
function laidOut(count: number, columns: number) {
  const style = document.createElement("style");
  style.textContent = compileString(`@use "src/v3/storefront/wholeRows" as *; .grid { @include whole-rows(${columns}); }`, {
    loadPaths: [process.cwd()],
  }).css;
  document.head.replaceChildren(style);
  document.body.innerHTML = `<div class="grid">${"<i></i>".repeat(count)}</div>`;
  const grid = document.querySelector(".grid")!;
  const shown = [...grid.children].filter((card) => getComputedStyle(card).display !== "none").length;
  return { shown, perRow: Number(/repeat\((\d+)/.exec(getComputedStyle(grid).gridTemplateColumns)?.[1]) };
}

describe("whole rows", () => {
  it("shows two full rows at most", () => {
    expect(laidOut(12, 6)).toEqual({ shown: 12, perRow: 6 });
    expect(laidOut(12, 5)).toEqual({ shown: 10, perRow: 5 });
    expect(laidOut(12, 4)).toEqual({ shown: 8, perRow: 4 });
    expect(laidOut(12, 3)).toEqual({ shown: 6, perRow: 3 });
  });

  it("leaves out the cards of a row they cannot fill", () => {
    expect(laidOut(11, 6)).toEqual({ shown: 6, perRow: 6 });
    expect(laidOut(9, 5)).toEqual({ shown: 5, perRow: 5 });
    expect(laidOut(5, 3)).toEqual({ shown: 3, perRow: 3 });
  });

  it("shares one row between four or five cards when the page has more a row", () => {
    expect(laidOut(5, 6)).toEqual({ shown: 5, perRow: 5 });
    expect(laidOut(4, 6)).toEqual({ shown: 4, perRow: 4 });
    expect(laidOut(4, 5)).toEqual({ shown: 4, perRow: 4 });
  });
});
