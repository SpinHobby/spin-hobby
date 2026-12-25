import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { WeekByWeek } from "./WeekByWeek";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const daily = [{ day: "2026-12-22", visit: 41, product_view: 30, add_to_cart: 6, checkout_view: 3, paid: 2 }];
const writeText = vi.fn(async (_text: string) => {});

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WeekByWeek />
    </QueryClientProvider>,
  );
/** The words of each line of the table, the header first. */
const lines = () =>
  within(screen.getByRole("table"))
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => cell.textContent));

beforeEach(() => {
  // only the date is held still: the page's own timers run as usual
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T18:00:00Z") });
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  vi.mocked(api).mockReset();
  writeText.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Week by week on the dashboard", () => {
  it("shows the steps alone against an API that sends no clicks per block", async () => {
    vi.mocked(api).mockResolvedValue({ daily });
    show();
    await screen.findByText("41");
    expect(api).toHaveBeenCalledWith("/admin/analytics?days=54");
    expect(screen.queryByRole("tab")).toBeNull();
    expect(lines()).toHaveLength(9);
    expect(lines()[1].slice(1)).toEqual(["41", "30", "6", "3", "2"]);
    expect(lines()[1][0]).toContain("Unfinished");
    expect(lines()[2].slice(1)).toEqual(Array(5).fill("Not counted"));
  });

  it("shows the clicks of each block, and copies both as CSV", async () => {
    const homeClicks = [{ day: "2026-12-23", block: "wall", count: 17 }];
    vi.mocked(api).mockResolvedValue({ daily, countingFrom: "2026-12-14", homeClicks, homeClicksFrom: "2026-12-21" });
    show();
    fireEvent.click(await screen.findByRole("tab", { name: "Home page clicks" }));
    expect(lines()[0].slice(0, 3)).toEqual(["Week from", "Banner", "Photo wall"]);
    expect(lines()[1].slice(1, 3)).toEqual(["0", "17"]);
    expect(lines()[2][1]).toBe("Not counted");

    fireEvent.click(screen.getByRole("button", { name: "Copy as CSV" }));
    await screen.findByText("Copied");
    expect(writeText.mock.calls[0][0]).toContain("2026-12-21,2026-12-27,unfinished week,41,30,6,3,2,0,17,");
  });

  it("asks for the weeks chosen", async () => {
    vi.mocked(api).mockResolvedValue({ daily });
    show();
    await screen.findByText("41");
    fireEvent.click(screen.getByRole("radio", { name: "52 weeks" }));
    await screen.findByText("41");
    expect(api).toHaveBeenLastCalledWith("/admin/analytics?days=362");
    expect(lines()).toHaveLength(53);
  });

  it("says when the numbers could not be read, and copies nothing", async () => {
    vi.mocked(api).mockRejectedValue(new Error("Offline"));
    show();
    await screen.findByText(/Couldn't load the weekly numbers/);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Copy as CSV" }).disabled).toBe(true);
  });
});
