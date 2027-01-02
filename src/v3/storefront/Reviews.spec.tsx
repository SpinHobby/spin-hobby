import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { Reviews } from "./Reviews";
import type { ReviewList } from "./reviewData";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const NONE: ReviewList = { summary: { count: 0, average: null, stars: [0, 0, 0, 0, 0] }, items: [] };
const SOME: ReviewList = {
  summary: { count: 1, average: 5, stars: [1, 0, 0, 0, 0] },
  items: [{ id: "r1", authorName: "Mika", rating: 5, title: null, body: "Lovely.", reply: null, createdAt: "2026-12-01T12:00:00Z" }],
};

const page = (list: ReviewList | null, itemId = "FIG1") => (
  <QueryClientProvider client={queryClient}>
    <Reviews itemId={itemId} list={list} />
  </QueryClientProvider>
);
const write = () => screen.getByRole("button", { name: "Write a review" });
const stars = () => screen.getAllByRole("radio") as HTMLInputElement[];
/** Presses a button as the keyboard does: with focus on it. */
const press = (button: HTMLElement) =>
  act(() => {
    button.focus();
    button.click();
  });
function fill() {
  fireEvent.click(stars()[4]);
  for (const box of screen.getAllByRole("textbox"))
    fireEvent.change(box, { target: { value: box.matches("[type=email]") ? "fan@example.com" : "149" } });
}

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.mocked(api).mockReset();
});

describe.each([
  ["with no reviews yet", NONE],
  ["with reviews", SOME],
])("keyboard focus, %s", (_, list) => {
  it("goes to the first star when the form opens, without choosing it, and back to the button on Cancel", () => {
    render(page(list));
    press(write());
    expect(document.activeElement).toBe(stars()[0]);
    expect(stars().some((s) => s.checked)).toBe(false);
    press(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(write());
  });

  it("goes to the thank-you once the review is sent", async () => {
    vi.mocked(api).mockResolvedValue({});
    render(page(list));
    press(write());
    fill();
    press(screen.getByRole("button", { name: "Send review" }));
    const thanks = await screen.findByText(/^Thanks! Your review/);
    await vi.waitFor(() => expect(document.activeElement).toBe(thanks));
    expect(thanks.getAttribute("role")).toBe("status");
  });

  it("keeps the form, with the reason, when the review is refused", async () => {
    vi.mocked(api).mockRejectedValue(new Error("We couldn't find that order."));
    render(page(list));
    press(write());
    fill();
    press(screen.getByRole("button", { name: "Send review" }));
    expect((await screen.findByRole("alert")).textContent).toBe("We couldn't find that order.");
    expect(stars()).toHaveLength(5);
  });

  it("is left alone when the page opens, when the reviews arrive and when the product changes", () => {
    const { rerender } = render(page(null));
    rerender(page(list));
    expect(document.activeElement).toBe(document.body);
    press(write());
    act(() => (document.activeElement as HTMLElement).blur());
    rerender(page(list, "FIG2"));
    write();
    expect(document.activeElement).toBe(document.body);
  });
});
