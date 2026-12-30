import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Legal from "./legal/Legal";
import SiteLayout from "./SiteLayout";
import Support from "./support/Support";

// the parts of the layout that ask the server for something, and are not what is tested here
vi.mock("./SiteFooter", () => ({ default: () => null }));
vi.mock("./ShopLogo", () => ({ ShopLogo: () => null }));
vi.mock("./welcome/Welcome", () => ({ WelcomeGate: () => null }));
vi.mock("./storeConfig", () => ({ useStoreConfig: () => null }));

/** Where the pretend answer (#shipping, #returns) is on the Support page. */
const ANSWER_Y = 700;

/** The window's scroll, as the visitor or the page moves it. */
function scrollWindow(y: number) {
  Object.defineProperty(window, "scrollY", { value: y, configurable: true, writable: true });
  window.dispatchEvent(new Event("scroll"));
}

beforeEach(() => {
  // jsdom lays nothing out: a page 5000px tall that can be scrolled
  Object.defineProperty(document.documentElement, "scrollHeight", { value: 5000, configurable: true });
  const scrollTo = (to?: ScrollToOptions | number) => scrollWindow(typeof to === "object" ? (to.top ?? 0) : 0);
  window.scrollTo = vi.fn(scrollTo) as typeof window.scrollTo;
  Element.prototype.scrollIntoView = vi.fn(() => scrollWindow(ANSWER_Y));
  scrollWindow(0);
});

afterEach(cleanup);

function Controls() {
  const navigate = useNavigate();
  return (
    <>
      <Link to="/first">to first</Link>
      <Link to="/second">to second</Link>
      <Link to="/support#shipping">to shipping</Link>
      <Link to="/support#no-such-answer">to nowhere</Link>
      <button onClick={() => navigate(-1)}>back</button>
      <button onClick={() => navigate(1)}>forward</button>
    </>
  );
}

function open(address: string) {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <Controls />
      <Routes>
        <Route element={<SiteLayout />}>
          <Route path="/first" element={<main>First page</main>} />
          <Route path="/second" element={<main>Second page</main>} />
          <Route path="/support" element={<Support />} />
          <Route path="/legal/*" element={<Legal />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const press = (name: string) => fireEvent.click(screen.getByText(name));

describe("where a content page opens", () => {
  it("opens a new page at the top", () => {
    open("/first");
    scrollWindow(1800);
    press("to second");

    screen.getByText("Second page");
    expect(window.scrollY).toBe(0);
  });

  it("puts Back and Forward where each page was left", () => {
    open("/first");
    scrollWindow(1800);
    press("to second");
    scrollWindow(400);

    press("back");
    screen.getByText("First page");
    expect(window.scrollY).toBe(1800);

    press("forward");
    screen.getByText("Second page");
    expect(window.scrollY).toBe(400);
  });

  it("leaves an address with a #place to the page: Support opens that answer and scrolls to it", () => {
    open("/first");
    scrollWindow(1800);
    press("to shipping");

    expect(document.querySelector<HTMLDetailsElement>("#shipping")?.open).toBe(true);
    expect(window.scrollY).toBe(ANSWER_Y);
  });

  it("goes Back to where Support was left, not to the answer in its address", () => {
    open("/support#shipping");
    scrollWindow(1200);
    press("to second");
    press("back");

    expect(document.querySelector<HTMLDetailsElement>("#shipping")?.open).toBe(true);
    expect(window.scrollY).toBe(1200);
  });

  it("keeps the browser from scrolling to the #place itself on Back, on that address only", () => {
    window.history.scrollRestoration = "auto";
    open("/support#shipping");
    expect(window.history.scrollRestoration).toBe("manual");
    press("to second");
    expect(window.history.scrollRestoration).toBe("auto");
    press("back");
    expect(window.history.scrollRestoration).toBe("manual");
    press("forward");
    expect(window.history.scrollRestoration).toBe("auto");
  });

  it("opens Support at the top when its address names an answer that is not there", () => {
    open("/first");
    scrollWindow(1800);
    press("to nowhere");

    expect(window.scrollY).toBe(0);
  });
});

describe("Skip to content", () => {
  it("comes first in the layout and moves focus past the header", () => {
    const { container } = open("/first");
    const skip = screen.getByRole("link", { name: "Skip to content" });
    expect(container.querySelector(".sl")?.firstElementChild).toBe(skip);

    fireEvent.click(skip);
    expect(document.activeElement).toBe(document.getElementById("content"));
    expect(document.activeElement?.contains(screen.getByText("First page"))).toBe(true);
  });
});

describe("the legal pages", () => {
  it.each(["/legal/terms", "/legal/privacy"])("%s has one main landmark", (address) => {
    open(address);
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });
});
