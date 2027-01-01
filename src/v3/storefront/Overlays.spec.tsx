import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Product } from "../types";
import { NotifyDialog } from "./Overlays";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const refuse = (message: string, status: number) => vi.mocked(api).mockRejectedValueOnce(Object.assign(new Error(message), { status }));
const onDone = vi.fn();
const show = () =>
  render(
    <NotifyDialog
      product={{ id: "FIG1", variationId: "V1", name: "Rem Figure" } as Product}
      email="fan@example.com"
      onClose={() => undefined}
      onDone={onDone}
    />,
  );
const email = () => screen.getByRole("textbox", { name: "Your email" });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Notify me" }));

afterEach(() => {
  cleanup();
  vi.mocked(api).mockReset();
  onDone.mockReset();
});

describe("the restock alert's errors", () => {
  it("are announced and tied to the email box, and the dialog stays open", async () => {
    show();
    expect(email().hasAttribute("aria-describedby")).toBe(false);
    refuse("Too many requests.", 429);
    save();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Too many requests.");
    expect(email().getAttribute("aria-describedby")).toBe(alert.id);
    expect(email().hasAttribute("aria-invalid")).toBe(false);
    screen.getByRole("dialog");

    // the same refusal again is a new alert, so it is announced again
    await waitFor(() => expect(screen.getByRole("button", { name: "Notify me" }).hasAttribute("disabled")).toBe(false));
    refuse("Too many requests.", 429);
    save();
    expect(screen.queryByRole("alert")).toBeNull();
    await screen.findByRole("alert");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("mark the email box as wrong only when the address was refused", async () => {
    show();
    refuse("Enter a valid email address.", 400);
    save();
    await screen.findByRole("alert");
    expect(email().getAttribute("aria-invalid")).toBe("true");
  });
});
