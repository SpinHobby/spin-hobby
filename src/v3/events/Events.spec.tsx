import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import Events from "./Events";
import { EVENTS_WAIT_MS } from "./useEvents";

// one event long over and one far ahead, so the test never goes out of date
vi.mock("../../features", () => ({ isOn: vi.fn(() => false) }));
vi.mock("../../lib/api", () => ({ api: vi.fn() }));
vi.mock("./data", async (original) => ({
  ...(await original<typeof import("./data")>()),
  EVENTS: [
    { name: "Old Con", city: "Calgary, AB", start: "2020-05-01", link: "https://example.com/old" },
    { name: "Calendar Expo", city: "Calgary, AB", start: "2999-05-01", end: "2999-05-03", link: "https://example.com/expo" },
  ],
}));

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/events"]}>
        <Events />
      </MemoryRouter>
    </QueryClientProvider>,
  );
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.mocked(api).mockReset();
  vi.mocked(isOn).mockReturnValue(false);
});

const calendarButton = () => screen.getByRole("button", { name: "Add Calendar Expo to your calendar" });

describe("Events: Add to calendar", () => {
  beforeEach(() => void show());

  it("is on the upcoming event only, outside the row's link", () => {
    expect(screen.getAllByRole("button")).toEqual([calendarButton()]);
    expect(calendarButton().closest("a")).toBeNull();
    expect(screen.getByRole("link", { name: /Calendar Expo/ }).getAttribute("href")).toBe("https://example.com/expo");
    expect(screen.getByRole("link", { name: /Old Con/ }).getAttribute("href")).toBe("https://example.com/old");
  });

  it("offers the two choices, and closes with Escape back on its button", () => {
    fireEvent.click(calendarButton());
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Download (.ics)", "Google Calendar"]);

    const choice = screen.getByRole("menuitem", { name: "Download (.ics)" });
    choice.focus();
    fireEvent.keyDown(choice, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(calendarButton());
  });

  it("opens Google Calendar in a new tab", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    fireEvent.click(calendarButton());
    fireEvent.click(screen.getByRole("menuitem", { name: "Google Calendar" }));

    expect(open).toHaveBeenCalledTimes(1);
    expect(String(open.mock.calls[0][0])).toContain("dates=29990501%2F29990504");
  });
});

describe("Events: the ones confirmed in Admin", () => {
  const NEW_CON = { name: "New Con", venue: null, city: null, start: "2998-01-02", end: null, link: null };
  const rows = () => screen.getAllByRole("listitem").map((li) => li.textContent);
  const isWaiting = () => !!screen.getByRole("heading", { name: "Coming up", hidden: true }).closest(".ev-wait");

  it("asks for nothing and shows the list in the code while the flag is off", () => {
    show();
    expect(api).not.toHaveBeenCalled();
    expect(isWaiting()).toBe(false);
    expect(rows()).toHaveLength(2);
  });

  it("show with the list, in date order, also without a city, an end or a link", async () => {
    vi.mocked(isOn).mockReturnValue(true);
    vi.mocked(api).mockResolvedValue({ events: [NEW_CON, { ...NEW_CON, name: "Past Con", start: "2021-02-03" }] });
    show();
    expect(isWaiting()).toBe(true);
    expect(await screen.findByText("New Con")).toBeTruthy();
    expect(api).toHaveBeenCalledWith("/events");
    expect(isWaiting()).toBe(false);
    expect(rows().map((r) => r?.replace(/^.*?\d+(–\d+)?/, "").split(/Calgary|↗|Add/)[0])).toEqual([
      "New Con",
      "Calendar Expo",
      "Past Con",
      "Old Con",
    ]);
    expect(screen.queryByRole("link", { name: /New Con/ })).toBeNull();
    // two past events, one of them without a city: still one city and one province
    expect([...document.querySelectorAll(".ev-stats dt")].map((dt) => dt.textContent)).toEqual(["2", "1", "1"]);
  });

  it("leave the list in the code when the shop cannot answer", async () => {
    vi.mocked(isOn).mockReturnValue(true);
    vi.mocked(api).mockRejectedValue(new Error("down"));
    show();
    await vi.waitFor(() => expect(isWaiting()).toBe(false));
    expect(rows()).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("do not move the page under a reader when the answer is late", async () => {
    vi.useFakeTimers();
    vi.mocked(isOn).mockReturnValue(true);
    let answer = (_: unknown) => {};
    vi.mocked(api).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    show();
    expect(isWaiting()).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(EVENTS_WAIT_MS));
    expect(isWaiting()).toBe(false);
    answer({ events: [NEW_CON] });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(rows()).toHaveLength(2);
  });
});
