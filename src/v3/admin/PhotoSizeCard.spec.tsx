import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PhotoSide } from "../types";
import { DEFAULT_SETTINGS } from "./data";
import { PhotoSizeCard } from "./PhotoSizeCard";
import type { Ctx } from "./Screens";

const api = vi.hoisted(() => vi.fn());
vi.mock("../../lib/api", () => ({ api }));

const show = (photo_max_side?: PhotoSide | null, isOwner = true) => {
  const ctx = { data: { settings: { ...DEFAULT_SETTINGS, photo_max_side } }, setData: vi.fn(), flash: vi.fn(), isOwner };
  render(<PhotoSizeCard ctx={ctx as unknown as Ctx} />);
  return ctx;
};
afterEach(() => {
  cleanup();
  api.mockReset();
});

describe("PhotoSizeCard", () => {
  it("offers three sizes with what each costs, and saves the one picked", async () => {
    api.mockResolvedValue({ settings: DEFAULT_SETTINGS });
    const ctx = show(3072);
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getAllByText(/MB a photo/)).toHaveLength(3);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /High/ }).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Maximum/ }));
    await waitFor(() => expect(ctx.setData).toHaveBeenCalled());
    expect(api).toHaveBeenCalledWith("/admin/settings", { method: "PUT", body: JSON.stringify({ photo_max_side: 4096 }) });
  });

  it("has nothing picked until the owner chooses, and says what size photos are until then", async () => {
    api.mockResolvedValue({ settings: DEFAULT_SETTINGS });
    show(null);
    expect(screen.getAllByRole<HTMLInputElement>("radio").some((r) => r.checked)).toBe(false);
    expect(screen.getByText(/Not chosen yet: new photos are 1200 px, or 1600 px/)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Standard/ }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/admin/settings", { method: "PUT", body: JSON.stringify({ photo_max_side: 2048 }) }),
    );
  });

  it("is read-only for staff", () => {
    show(2048, false);
    expect(screen.getAllByRole<HTMLInputElement>("radio").every((r) => r.disabled)).toBe(true);
  });

  it("is not there with a server that has no such setting", () => {
    show();
    expect(screen.queryByText("Photo size")).toBeNull();
  });
});
