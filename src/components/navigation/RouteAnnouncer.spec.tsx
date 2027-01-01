import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RouteAnnouncer } from "./RouteAnnouncer";

/** A page that sets its title and draws its heading, at once or once its data has come. */
function Page({ title, after = 0 }: { title: string; after?: number }) {
  const [ready, setReady] = useState(after === 0);
  useEffect(() => {
    const t = window.setTimeout(() => setReady(true), after);
    return () => window.clearTimeout(t);
  }, [after]);
  useEffect(() => {
    if (ready) document.title = title;
  }, [ready, title]);
  return <main>{ready ? <h1>{title}</h1> : <p>Loading</p>}</main>;
}

let go: (path: string) => void;
function Shop() {
  const navigate = useNavigate();
  go = (path) => act(() => void navigate(path));
  return (
    <>
      <button type="button">Cart</button>
      <button type="button">Menu</button>
      <Routes>
        <Route path="/" element={<Page key="home" title="Home" />} />
        <Route path="/figures" element={<Page key="figures" title="Figures" />} />
        <Route path="/slow" element={<Page key="slow" title="Slow page" after={500} />} />
        <Route path="/twin" element={<Page key="twin" title="Home" />} />
      </Routes>
      <RouteAnnouncer />
    </>
  );
}

/** Time passing, in small steps so the page draws in between, as it does in a browser. */
const wait = (ms: number) => {
  for (let passed = 0; passed < ms; passed += 50) act(() => vi.advanceTimersByTime(50));
};
const said = () => document.querySelector("[data-announcer]")?.textContent;
const button = (name: string) => screen.getByRole("button", { name });
const heading = () => screen.getByRole("heading", { level: 1 });

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom lays nothing out: every element counts as on screen
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  document.title = "Before";
  render(
    <MemoryRouter>
      <Shop />
    </MemoryRouter>,
  );
  wait(2000);
});
afterEach(() => {
  wait(2000);
  cleanup();
  vi.useRealTimers();
  document.querySelector("[data-announcer]")!.textContent = "";
});

describe("RouteAnnouncer", () => {
  it("says nothing and moves no focus on the first load", () => {
    expect(said()).toBe("");
    expect(document.activeElement).toBe(document.body);
  });

  it("settles at once on a page that sets its title as it is drawn", () => {
    button("Menu").focus();
    go("/figures");
    wait(100);
    expect(document.activeElement).toBe(heading());
    wait(150);
    expect(said()).toBe("Figures");
  });

  it("waits for a page whose title and heading come later", () => {
    go("/slow");
    wait(400);
    expect(said()).toBe("");
    expect(document.activeElement).toBe(document.body);
    wait(200);
    expect(document.activeElement).toBe(heading());
    wait(150);
    expect(said()).toBe("Slow page");
  });

  it("settles by the time limit when both pages have the same title", () => {
    go("/twin");
    wait(1400);
    expect(document.activeElement).toBe(document.body);
    wait(100);
    expect(document.activeElement).toBe(heading());
  });

  it.each([
    ["tabbed", () => fireEvent.keyDown(document.activeElement!, { key: "Tab" })],
    ["pressed", () => fireEvent.pointerDown(button("Cart"))],
  ])("leaves focus where the visitor has %s to", (_, move) => {
    button("Menu").focus();
    go("/slow");
    wait(200);
    move();
    button("Cart").focus();
    wait(600);
    expect(said()).toBe("Slow page");
    expect(document.activeElement).toBe(button("Cart"));
  });

  it("still goes to the heading after a press that moved no focus, or a move the page made itself", () => {
    button("Menu").focus();
    go("/slow");
    fireEvent.pointerDown(document.body);
    wait(600);
    expect(document.activeElement).toBe(heading());

    go("/figures");
    button("Cart").focus();
    wait(100);
    expect(document.activeElement).toBe(heading());
  });
});
