import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Events from "./Events";

// one event long over and one far ahead, so the test never goes out of date
vi.mock("./data", () => ({
  EVENTS: [
    { name: "Old Con", city: "Calgary, AB", start: "2020-05-01", link: "https://example.com/old" },
    { name: "Calendar Expo", city: "Calgary, AB", start: "2999-05-01", end: "2999-05-03", link: "https://example.com/expo" },
  ],
}));

beforeEach(() => {
  render(
    <MemoryRouter initialEntries={["/events"]}>
      <Events />
    </MemoryRouter>,
  );
});
afterEach(cleanup);

const calendarButton = () => screen.getByRole("button", { name: "Add Calendar Expo to your calendar" });

describe("Events: Add to calendar", () => {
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
