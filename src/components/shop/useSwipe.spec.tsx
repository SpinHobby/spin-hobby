import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSwipe } from "./useSwipe";

const onSwipe = vi.fn();
const onOpen = vi.fn((e: React.MouseEvent) => e.preventDefault());

function Box() {
  return (
    <div data-testid="box" {...useSwipe(onSwipe)}>
      <a href="/item" onClick={onOpen}>
        Item
      </a>
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const finger = { pointerType: "touch", isPrimary: true };
const drag = (dx: number, dy: number, pointer: object = finger) => {
  const item = screen.getByRole("link");
  fireEvent.pointerDown(item, { clientX: 200, clientY: 200, ...pointer });
  fireEvent.pointerUp(item, { clientX: 200 + dx, clientY: 200 + dy, ...pointer });
};
const click = (detail = 1) => fireEvent.click(screen.getByRole("link"), { detail });

describe("useSwipe", () => {
  it("hears one step per swipe: left is the next one, right the one before", () => {
    render(<Box />);
    drag(-80, 10);
    expect(onSwipe.mock.calls).toEqual([[1]]);
    drag(80, -10);
    expect(onSwipe.mock.calls).toEqual([[1], [-1]]);
  });

  it.each([
    ["a mostly vertical drag", -80, 120],
    ["a diagonal one", -80, 80],
    ["a short one", -39, 0],
    ["a tap", 0, 0],
  ])("leaves %s alone", (_, dx, dy) => {
    render(<Box />);
    drag(dx, dy);
    click();
    expect(onSwipe).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("is for one finger: not a mouse, not a pinch", () => {
    render(<Box />);
    drag(-80, 0, { pointerType: "mouse", isPrimary: true });
    fireEvent.pointerDown(screen.getByRole("link"), { clientX: 200, clientY: 200, ...finger });
    drag(-80, 0, { pointerType: "touch", isPrimary: false });
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("forgets a finger the browser took over to scroll", () => {
    render(<Box />);
    const item = screen.getByRole("link");
    fireEvent.pointerDown(item, { clientX: 200, clientY: 200, ...finger });
    fireEvent.pointerCancel(item, finger);
    fireEvent.pointerUp(item, { clientX: 100, clientY: 200, ...finger });
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("keeps the link shut after a swipe, and opens it on the next tap", () => {
    render(<Box />);
    drag(-80, 0);
    click();
    expect(onOpen).not.toHaveBeenCalled();
    drag(0, 0);
    click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("never swallows the keyboard's Enter", () => {
    render(<Box />);
    drag(-80, 0);
    click(0);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
