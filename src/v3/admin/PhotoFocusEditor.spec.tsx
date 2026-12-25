import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { PhotoFocusEditor } from "./PhotoFocusEditor";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const URL = "https://photos.example/booth.webp";
const ring = () => document.querySelector<HTMLElement>(".ad-focus__ring")!.style;
const press = (key: string, shiftKey = false) => fireEvent.keyDown(screen.getByLabelText(/^The whole photo/), { key, shiftKey });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("the Face editor for product photos", () => {
  it("loads the saved point, saves a new one for that photo and passes on the product's points", async () => {
    const focus = { [URL]: { x: 30, y: 20, zoom: 1.5 } };
    vi.mocked(api).mockResolvedValue({ focus });
    const onSaved = vi.fn();
    const onClose = vi.fn();
    render(<PhotoFocusEditor productId="FIG1" url={URL} onSaved={onSaved} onClose={onClose} />);
    await waitFor(() => expect(ring().left).toBe("30%"));
    press("ArrowDown");
    fireEvent.click(button("Save face"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(JSON.parse(String(vi.mocked(api).mock.calls[1][1]?.body))).toEqual({ url: URL, x: 30, y: 22, zoom: 1.5 });
    expect(onSaved).toHaveBeenCalledWith(focus);
  });

  it("starts on the shop's guess, and stays open with the reason when a save is refused", async () => {
    vi.mocked(api).mockResolvedValueOnce({ focus: {} });
    const onClose = vi.fn();
    render(<PhotoFocusEditor productId="FIG1" url={URL} onClose={onClose} />);
    await screen.findByText(/No mark saved yet/);
    expect([ring().left, ring().top]).toEqual(["50%", "40%"]);
    vi.mocked(api).mockRejectedValueOnce(new Error("That photo does not belong to this product."));
    fireEvent.click(button("Save face"));
    expect((await screen.findByRole("alert")).textContent).toBe("That photo does not belong to this product.");
    expect(onClose).not.toHaveBeenCalled();
  });
});
