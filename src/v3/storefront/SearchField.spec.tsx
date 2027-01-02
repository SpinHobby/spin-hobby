import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { SearchField } from "./SearchField";
import { rememberSearch } from "./searchSuggestData";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));
vi.mock("../../features", async (original) => ({ ...(await original<typeof import("../../features")>()), isOn: () => false }));

const onSearch = vi.fn();
function Header() {
  const [text, setText] = useState("");
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <SearchField
        id="q"
        value={text}
        placeholder="Search"
        currency="CAD"
        onChange={setText}
        onSearch={onSearch}
        onProduct={() => undefined}
        onSeries={() => undefined}
        onCategory={() => undefined}
      />
      <button type="submit">Go</button>
    </form>
  );
}

const box = () => screen.getByRole("combobox");
const list = () => screen.queryByRole("listbox");
const clear = () => screen.getByRole("button", { name: "Clear recent searches" });
const focus = (el: HTMLElement) => act(() => el.focus());

beforeEach(() => {
  localStorage.clear();
  onSearch.mockReset();
  vi.mocked(api).mockResolvedValue({ products: [], series: [], categories: [] });
  render(
    <QueryClientProvider client={queryClient}>
      <Header />
    </QueryClientProvider>,
  );
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  localStorage.clear();
});

describe("leaving the search box by keyboard", () => {
  it("closes the suggestions when focus moves to something outside", () => {
    focus(box());
    fireEvent.change(box(), { target: { value: "miku" } });
    expect(list()).not.toBeNull();
    focus(screen.getByRole("button", { name: "Go" }));
    expect(list()).toBeNull();
    expect(box().getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps recent searches open on the way to their Clear button, and closes them after it", () => {
    rememberSearch("rem");
    focus(box());
    focus(clear());
    expect(list()).not.toBeNull();
    focus(screen.getByRole("button", { name: "Go" }));
    expect(list()).toBeNull();
  });

  it("keeps the suggestions open when focus goes nowhere (another window)", () => {
    focus(box());
    fireEvent.change(box(), { target: { value: "miku" } });
    fireEvent.blur(box(), { relatedTarget: null });
    expect(list()).not.toBeNull();
  });
});

describe("Escape", () => {
  it("closes the list from the Clear button and puts focus back in the box", () => {
    rememberSearch("rem");
    focus(box());
    focus(clear());
    fireEvent.keyDown(clear(), { key: "Escape" });
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it("closes the list from the box, and an arrow key opens it again", () => {
    rememberSearch("rem");
    focus(box());
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(list()).toBeNull();
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(list()).not.toBeNull();
  });
});

it("puts focus in the box when the recent searches are cleared by keyboard", () => {
  rememberSearch("rem");
  focus(box());
  focus(clear());
  fireEvent.click(clear());
  expect(list()).toBeNull();
  expect(document.activeElement).toBe(box());
});

it("still searches for a suggestion that is clicked", () => {
  rememberSearch("rem");
  focus(box());
  fireEvent.click(screen.getByRole("option", { name: "rem" }));
  expect(onSearch).toHaveBeenCalledWith("rem");
  expect(list()).toBeNull();
});
