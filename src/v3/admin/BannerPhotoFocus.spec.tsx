import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BannerPhotoFocus } from "./BannerPhotoFocus";

const URL = "https://photos.example/booth.webp";
const ring = () => document.querySelector<HTMLElement>(".ad-focus__ring")!.style;
const press = (key: string, shiftKey = false) => fireEvent.keyDown(screen.getByLabelText(/^The whole photo/), { key, shiftKey });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

afterEach(cleanup);

describe("the point to keep in view on a banner ad's own photo", () => {
  it("starts on the middle, shows the point in the preview while it moves, and saves it on the ad", async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(<BannerPhotoFocus url={URL} saved={undefined} onSave={onSave} onClose={onClose} />);
    expect([ring().left, ring().top]).toEqual(["50%", "50%"]);
    expect(button("Use the middle").disabled).toBe(true);
    press("ArrowRight", true);
    press("ArrowUp");
    fireEvent.change(screen.getByRole("slider"), { target: { value: "2" } });
    const preview = document.querySelector<HTMLElement>(".sf-hero__photo img")!.style;
    expect(["--fx", "--fy", "--fz"].map((v) => preview.getPropertyValue(v))).toEqual(["60%", "48%", "2"]);
    fireEvent.click(button("Save point"));
    expect(onSave).toHaveBeenCalledWith({ photo_focus: { x: 60, y: 48, zoom: 2 } });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("starts on the saved point, stays inside the photo, and can go back to the middle", () => {
    const onSave = vi.fn();
    render(<BannerPhotoFocus url={URL} saved={{ x: 95, y: 20, zoom: 1.5 }} onSave={onSave} onClose={vi.fn()} />);
    press("ArrowRight", true);
    expect([ring().left, ring().top]).toEqual(["100%", "20%"]);
    fireEvent.click(button("Use the middle"));
    expect(onSave).toHaveBeenCalledWith({ photo_focus: null });
  });
});
