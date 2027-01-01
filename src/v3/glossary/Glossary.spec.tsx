import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Glossary from "./Glossary";
import { fetchGlossary } from "./glossaryApi";

vi.mock("./glossaryApi", () => ({ fetchGlossary: vi.fn() }));

const TERMS = [
  { id: "1", term: "Pokémon", meaning: "A series." },
  { id: "2", term: "Prize figure", meaning: "Made for crane games." },
  { id: "3", term: "Scale figure", meaning: "Sized to a ratio." },
];

function Address() {
  const { search, hash } = useLocation();
  return <output data-testid="address">{search + hash}</output>;
}
const address = () => screen.getByTestId("address").textContent;
const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Glossary />
      <Address />
    </MemoryRouter>,
  );
const shown = () => screen.queryAllByRole("definition").map((d) => d.textContent);

const scrolledTo = vi.fn();
beforeEach(() => {
  vi.mocked(fetchGlossary).mockResolvedValue(TERMS);
  Element.prototype.scrollIntoView = function () {
    scrolledTo(this.id);
  };
});
afterEach(() => {
  cleanup();
  scrolledTo.mockClear();
});

describe("Glossary", () => {
  it("keeps the search in the address and drops it when cleared", async () => {
    open("/glossary");
    const box = await screen.findByRole("searchbox", { name: "Search the glossary" });
    fireEvent.change(box, { target: { value: "pokemon" } });
    expect(shown()).toEqual(["A series."]);
    expect(address()).toBe("?q=pokemon");
    fireEvent.change(box, { target: { value: "" } });
    expect(shown()).toHaveLength(3);
    expect(address()).toBe("");
  });

  it("starts from the search in the address", async () => {
    open("/glossary?q=ratio");
    expect(await screen.findByRole("searchbox")).toHaveProperty("value", "ratio");
    expect(shown()).toEqual(["Sized to a ratio."]);
  });

  it("says when nothing matches, and clears the search", async () => {
    open("/glossary?q=xyz");
    expect((await screen.findByText("No term matches “xyz”")).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(shown()).toHaveLength(3);
    expect(address()).toBe("");
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  it("links only the letters that have terms, to the first of each", async () => {
    open("/glossary");
    await screen.findByRole("searchbox");
    const letters = screen.getByRole("navigation", { name: "Jump to a letter" }).querySelectorAll("a");
    expect([...letters].map((a) => a.getAttribute("href"))).toEqual(["/glossary#pokemon", "/glossary#scale-figure"]);
  });

  it("scrolls to and lights up the term in the address", async () => {
    open("/glossary#prize-figure");
    // the page scrolls just after it shows the terms (an effect), so the scroll itself is waited for, not the terms
    await waitFor(() => expect(scrolledTo).toHaveBeenCalledWith("prize-figure"));
    expect(document.getElementById("prize-figure")?.classList.contains("is-target")).toBe(true);
  });

  it("keeps the error state, with no search box", async () => {
    vi.mocked(fetchGlossary).mockRejectedValue(new Error("The API is down"));
    open("/glossary");
    expect(await screen.findByText("The API is down")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("keeps the empty state, with no search box", async () => {
    vi.mocked(fetchGlossary).mockResolvedValue([]);
    open("/glossary?q=scale");
    expect(await screen.findByText("No terms yet. Check back soon.")).toBeTruthy();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});
