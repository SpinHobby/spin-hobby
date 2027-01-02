import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { productPhoto, type PhotoFrame } from "../photo";
import type { Product } from "../types";
import { arrivalLabel } from "../format";
import { SHOP_TRANSIT } from "../shopTransit";
import { BuyBox, Details, Gallery, Slide } from "./ProductPage";
import type { CardActions } from "./ProductViews";

const SIDE = 400;
/** Each test has a photo of its own: what is known about a photo's shape is kept by its address. */
let made = 0;

function figure(frame?: PhotoFrame): Product {
  const url = `/photos/figure-${++made}.jpg`;
  return {
    id: "item-1",
    variationId: "var-1",
    name: "Rem Figure",
    series: "Re:ZERO",
    character: "Rem",
    category: "Figures",
    images: [url],
    frames: frame ? { [url]: frame } : {},
    priceCents: 5500,
    compareAtCents: null,
    currency: "CAD",
    status: "in",
    stockCount: null,
    releaseMonth: null,
    orderByDate: null,
    rank: null,
    maxPerCustomer: null,
  };
}

/** The browser finishing a copy of the photo `width` pixels wide, twice as tall as wide. */
function arrive(img: HTMLElement, width: number) {
  Object.defineProperties(img, {
    naturalWidth: { value: width, configurable: true },
    naturalHeight: { value: width * 2, configurable: true },
  });
  fireEvent.load(img);
}

function show(p: Product) {
  const onOpen = vi.fn();
  render(<Slide p={p} src={p.images[0]} n={0} active onOpen={onOpen} />);
  return { slide: screen.getByRole("button", { name: "Enlarge photo 1" }), img: screen.getByAltText(p.name), onOpen };
}

const down = (el: HTMLElement) => fireEvent.pointerDown(el, { clientX: 200, clientY: 300, pointerType: "mouse", button: 0 });
const move = (el: HTMLElement, by: number) => fireEvent.pointerMove(el, { clientX: 200, clientY: 300 + by });
function release(el: HTMLElement) {
  fireEvent.pointerUp(el);
  fireEvent.click(el);
}
const place = (img: HTMLElement) => img.style.getPropertyValue("--fy");

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(SIDE);
  // jsdom draws nothing: with no canvas a photo is taken to have no bars
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  HTMLElement.prototype.setPointerCapture = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
});

describe("dragging the product page's photo", () => {
  it("moves with the pointer and stays where it was let go, without enlarging", () => {
    const { slide, img, onOpen } = show(figure());
    arrive(img, 480);
    expect(place(img)).toBe("5%");

    down(slide);
    move(slide, -100);
    expect(place(img)).toBe("30%");
    release(slide);

    expect(place(img)).toBe("30%");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("keeps its place when a larger copy arrives, during the drag or after it", () => {
    const { slide, img } = show(figure({ x: 50, y: 10, zoom: 1 }));
    arrive(img, 480);
    expect(place(img)).toBe("10%");

    down(slide);
    move(slide, -100);
    arrive(img, 800);
    expect(place(img)).toBe("35%");
    move(slide, -200);
    release(slide);
    arrive(img, 1600);

    expect(place(img)).toBe("60%");
  });

  it("keeps its place when a larger copy arrives elsewhere on the page", () => {
    const p = figure();
    const { slide, img } = show(p);
    Object.defineProperty(img, "complete", { value: true });
    arrive(img, 480);
    down(slide);
    move(slide, -100);
    release(slide);

    render(<img {...productPhoto(p, p.images[0], 1600)} alt="elsewhere" />);
    arrive(screen.getByAltText("elsewhere"), 1600);

    expect(place(img)).toBe("30%");
    expect(place(screen.getByAltText("elsewhere"))).toBe("5%");
  });

  it("enlarges on a plain click", () => {
    const { slide, img, onOpen } = show(figure());
    arrive(img, 480);
    down(slide);
    release(slide);
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe("the full photo over the product page", () => {
  it("stays at the photo looked at when the strip under it moves, and leaves the strip there on closing", () => {
    const scrollTo = vi.fn();
    HTMLElement.prototype.scrollTo = scrollTo;
    const p = { ...figure(), images: ["/photos/a.jpg", "/photos/b.jpg", "/photos/c.jpg"] };
    const { container } = render(<Gallery p={p} />);
    const strip = container.querySelector(".sf-pp__main")!;
    fireEvent.click(screen.getByRole("button", { name: "Full photo" }));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });

    fireEvent.scroll(strip);
    expect(screen.getByRole("dialog").textContent).toContain("3 / 3");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 2 * SIDE, behavior: "instant" });
    // the strip answers the shopper's own swipes again
    fireEvent.scroll(strip);
    expect(screen.getByRole("button", { name: "Enlarge photo 1" }).className).toContain("is-active");
    Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
  });
});

describe("the condition in the product page's details", () => {
  const card = (): Product => ({ ...figure(), productType: "Trading card", condition: "like_new", boxCondition: null });

  it("has a row for what staff said, and none for what they did not", () => {
    render(<Details p={card()} currency="CAD" />);
    expect(screen.getByText("Condition").nextElementSibling?.textContent).toBe("Like new");
    expect(screen.queryByText("Box condition")).toBeNull();
  });

  it("is absent with the flag off", () => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    render(<Details p={card()} currency="CAD" />);
    expect(screen.getByText("Trading card")).toBeTruthy();
    expect(screen.queryByText("Condition")).toBeNull();
  });
});

describe("the version in the product page's details", () => {
  const flag = (on: boolean) => vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "productHeading" && on);
  const dressed = (): Product => ({ ...figure(), version: "Flower Dress" });

  it("has a row with the flag on", () => {
    flag(true);
    render(<Details p={dressed()} currency="CAD" />);
    expect(screen.getByText("Version").nextElementSibling?.textContent).toBe("Flower Dress");
  });

  it("is absent with the flag off", () => {
    flag(false);
    render(<Details p={dressed()} currency="CAD" />);
    expect(screen.getByText("Character")).toBeTruthy();
    expect(screen.queryByText("Version")).toBeNull();
    expect(screen.queryByText("Flower Dress")).toBeNull();
  });
});

describe("the line under the photos about the actual box", () => {
  const LINE = "Photos show the actual sealed box you will receive";
  const keychain = (): Product => ({ ...figure(), productType: "Keychain", stockCount: 1, boxCondition: "sealed", photosShowBox: true });
  afterEach(() => vi.restoreAllMocks());

  it("shows for a marked, sealed, single item", () => {
    render(<Gallery p={keychain()} />);
    expect(screen.getByText(LINE)).toBeTruthy();
  });

  it("is absent without the mark", () => {
    render(<Gallery p={{ ...keychain(), photosShowBox: false }} />);
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it("is absent with the flag off", () => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    render(<Gallery p={keychain()} />);
    expect(screen.queryByText(LINE)).toBeNull();
  });
});

describe("a photo's alt text", () => {
  it("is the photo's own when it has one, else the product's name and the photo's place", () => {
    const p = figure();
    const [front] = p.images;
    const back = "/photos/back.jpg";
    render(<Gallery p={{ ...p, images: [front, back], alts: { [front]: "Rem in a blue dress, <b>boxed</b>" } }} />);
    // shown as the characters it is, never read as HTML
    expect(screen.getByAltText("Rem in a blue dress, <b>boxed</b>").getAttribute("src")).toContain(front);
    expect(screen.getByAltText("Rem Figure, photo 2").getAttribute("src")).toContain(back);
    expect(screen.queryByAltText("Rem Figure")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enlarge photo 1" }));
    expect(screen.getByAltText("Rem in a blue dress, <b>boxed</b>, photo 1 of 2")).toBeTruthy();
  });
});

describe("an item without an online price", () => {
  afterEach(() => vi.restoreAllMocks());
  const show = (form: boolean) => {
    vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "contactForm" && form);
    const none = vi.fn();
    const a = {
      currency: "CAD" as const,
      inCart: () => false,
      wished: () => false,
      onAdd: none,
      onNotify: none,
      onWish: none,
      onOpen: none,
    };
    const p = { ...figure(), priceCents: 0 };
    render(
      <MemoryRouter>
        <BuyBox p={p} a={a} inCartQty={0} cartSubtotal={0} onAddQty={none} onBuyNow={none} onViewCart={none} onToast={none} />
      </MemoryRouter>,
    );
    return screen.getByRole("link", { name: "Ask for the price" }).getAttribute("href");
  };

  it("says to write when the button opens the contact form", () => {
    expect(show(true)).toBe("/support?topic=other&product=item-1#contact");
    expect(screen.getByText(/Write to us and we'll tell you the price/)).toBeTruthy();
  });

  it("says to email when the button opens the mail app", () => {
    expect(show(false)).toMatch(/^mailto:/);
    expect(screen.getByText(/Email us and we'll tell you the price/)).toBeTruthy();
  });
});

describe("an item without a description", () => {
  afterEach(() => vi.restoreAllMocks());
  it.each([
    [true, "Write to us"],
    [false, "Email us"],
  ])("with the contact form %s, says: %s", (form, words) => {
    vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "contactForm" && form);
    render(<Details p={figure()} currency="CAD" />);
    expect(screen.getByText(/^No description yet/).textContent).toBe(`No description yet. ${words} if you'd like more photos or details.`);
  });
});

describe("keyboard focus after Add to cart", () => {
  function Page({ stockCount }: { stockCount: number }) {
    const [inCart, setInCart] = useState(0);
    return (
      <MemoryRouter>
        <BuyBox
          p={{ ...figure(), stockCount }}
          a={{ currency: "CAD", wished: () => false } as unknown as CardActions}
          inCartQty={inCart}
          cartSubtotal={0}
          onAddQty={(_, n) => setInCart((q) => q + n)}
          onBuyNow={() => undefined}
          onViewCart={() => undefined}
          onToast={() => undefined}
        />
        <button type="button">Elsewhere</button>
      </MemoryRouter>
    );
  }
  function open(stockCount: number, { lively = false, reduced = false } = {}) {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: reduced && query.includes("reduce"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "livelyMotion" && lively);
    render(<Page stockCount={stockCount} />);
    return screen.getByRole("button", { name: /Add to cart/ });
  }
  const press = (button: HTMLElement, from = button) =>
    act(() => {
      from.focus();
      button.click();
    });
  const box = () => document.querySelector(".sf-pp__added");

  it.each([
    ["with the lively motion off", {}],
    ["for a shopper who asked for less motion", { lively: true, reduced: true }],
  ])("moves to the In your cart box when the last one is added, %s", (_, how) => {
    press(open(1, how));
    expect(box()).not.toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it("stays on the button while there are more to buy", () => {
    const add = open(3);
    press(add);
    expect(box()).not.toBeNull();
    expect(add.isConnected).toBe(true);
    expect(document.activeElement).toBe(add);
  });

  it("is left alone when it is not in the buy row", () => {
    const add = open(1);
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    press(add, elsewhere);
    expect(box()).not.toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("with the lively motion on, moves only when the button has finished saying Added", () => {
    vi.useFakeTimers();
    try {
      const add = open(1, { lively: true });
      press(add);
      act(() => vi.advanceTimersByTime(1000));
      expect(document.activeElement).toBe(add);
      act(() => vi.advanceTimersByTime(400));
      expect(document.activeElement).toBe(box());
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the arrival estimate by the buy buttons", () => {
  const { standard, express } = SHOP_TRANSIT;
  const sentence = () =>
    `Order today, arrives around ${arrivalLabel(standard.min, standard.max)} in Canada (express: ${arrivalLabel(express.min, express.max)}).`;
  /** The buy box with only the trust line's flag on or off. */
  function box(trustLine: boolean, over: Partial<Product>) {
    vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "trustLine" && trustLine);
    const a = { currency: "CAD", onNotify: vi.fn(), onWish: vi.fn(), wished: () => false } as unknown as CardActions;
    const p = { ...figure(), series: null, ...over };
    const { container } = render(
      <MemoryRouter>
        <BuyBox p={p} a={a} inCartQty={0} cartSubtotal={0} onAddQty={vi.fn()} onBuyNow={vi.fn()} onViewCart={vi.fn()} onToast={vi.fn()} />
      </MemoryRouter>,
    );
    return {
      estimates: [...container.querySelectorAll(".sf-pp__arrival")],
      trust: container.querySelector(".sf-trustline"),
      buy: container.querySelector(".sf-pp__buyrow"),
    };
  }
  const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("is under the buttons, right above the trust line, with the flag on", () => {
    const { estimates, trust, buy } = box(true, { status: "in" });
    expect(estimates.map((e) => e.textContent)).toEqual([sentence()]);
    expect(follows(buy!, estimates[0]!)).toBe(true);
    expect(estimates[0]!.nextElementSibling).toBe(trust);
  });

  it("is above the buttons, with no trust line, with the flag off", () => {
    const { estimates, trust, buy } = box(false, { status: "low" });
    expect(estimates.map((e) => e.textContent)).toEqual([sentence()]);
    expect(estimates[0]!.className).toBe("sf-pp__arrival");
    expect(follows(estimates[0]!, buy!)).toBe(true);
    expect(trust).toBeNull();
  });

  it.each<[string, Partial<Product>]>([
    ["a pre-order", { status: "pre" }],
    ["a sold item", { status: "out" }],
    ["an item without a price", { status: "in", priceCents: 0 }],
  ])("is absent for %s, flag on or off", (_, over) => {
    expect(box(true, over).estimates).toEqual([]);
    cleanup();
    expect(box(false, over).estimates).toEqual([]);
  });
});
