import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCloseWhenDocked, useModalFocus, useToast } from "./hooks";

afterEach(cleanup);

describe("useToast", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  it("shows a message for a moment, and one that asks for longer until its own time is up", () => {
    const { result } = renderHook(() => useToast());
    act(() => result.current.flash("Saved"));
    expect(result.current.toast).toBe("Saved");
    pass(2200);
    expect(result.current.toast).toBe("");

    act(() => result.current.flash({ text: "Several sentences", ms: 30_000 }));
    pass(29_999);
    expect(result.current.toast).toBe("Several sentences");
    pass(1);
    expect(result.current.toast).toBe("");
  });

  it("gives the message after a long one its usual time", () => {
    const { result } = renderHook(() => useToast());
    act(() => result.current.flash({ text: "Several sentences", ms: 30_000 }));
    act(() => result.current.flash("Saved"));
    pass(2200);
    expect(result.current.toast).toBe("");
  });
});

/** A page with an opener, and a layer that can take the opener out of use while it is open (a photo swapped for the next one). */
function Page() {
  const [open, setOpen] = useState(false);
  const [openerOff, setOpenerOff] = useState(false);
  return (
    <>
      <button disabled={openerOff} onClick={() => setOpen(true)}>
        Opener
      </button>
      <button id="next-best">Next best</button>
      {open && <Layer onClose={() => setOpen(false)} onSwap={() => setOpenerOff(true)} />}
    </>
  );
}
function Layer({ onClose, onSwap }: { onClose: () => void; onSwap: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useModalFocus(panel, { onClose, fallback: () => document.getElementById("next-best") });
  return (
    <div ref={panel} role="dialog">
      <button data-autofocus>Close</button>
      <button onClick={onSwap}>Swap</button>
    </div>
  );
}
function openLayer() {
  render(<Page />);
  const opener = screen.getByRole("button", { name: "Opener" });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe("useModalFocus", () => {
  it("moves focus in, makes the page behind inert, and gives focus back to the opener on Escape", async () => {
    const opener = openLayer();
    expect(document.activeElement).toBe(screen.getByText("Close"));
    expect(opener.hasAttribute("inert")).toBe(true);

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
    expect(opener.hasAttribute("inert")).toBe(false);
  });

  it("gives focus to the fallback when the opener is still there but cannot take it", async () => {
    openLayer();
    fireEvent.click(screen.getByText("Swap"));

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    await vi.waitFor(() => expect(document.activeElement?.id).toBe("next-best"));
  });
});

describe("useCloseWhenDocked", () => {
  function Sheet({ open, position, onClose }: { open: boolean; position: "fixed" | "sticky"; onClose: () => void }) {
    const sheet = useRef<HTMLElement>(null);
    useCloseWhenDocked(sheet, open, onClose);
    return <aside ref={sheet} style={{ position }} />;
  }

  it("closes an open sheet once a resize has made it a column of the page", () => {
    const onClose = vi.fn();
    const { rerender } = render(<Sheet open position="fixed" onClose={onClose} />);
    fireEvent(window, new Event("resize"));
    expect(onClose).not.toHaveBeenCalled();

    rerender(<Sheet open position="sticky" onClose={onClose} />);
    fireEvent(window, new Event("resize"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves a closed one alone", () => {
    const onClose = vi.fn();
    render(<Sheet open={false} position="sticky" onClose={onClose} />);
    fireEvent(window, new Event("resize"));
    expect(onClose).not.toHaveBeenCalled();
  });
});
