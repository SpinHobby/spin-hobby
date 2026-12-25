import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SponsorBadge } from "./SponsorBadge";
import { sponsorProblems } from "./announcement";
import { SPONSOR_MAX_TEXT, type Sponsor } from "./layout";

const sponsor: Sponsor = { text: "Sponsor of Example Con", link: null, startsAt: null, endsAt: null, allowed: true };
const show = (patch: Partial<Sponsor> | null) =>
  render(
    <MemoryRouter>
      <SponsorBadge sponsor={patch && { ...sponsor, ...patch }} />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime("2027-05-21T18:00:00Z");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("SponsorBadge", () => {
  it("shows nothing without a sponsor, before the start or after the end", () => {
    for (const patch of [null, { startsAt: "2027-05-21T18:00:01Z" }, { endsAt: "2027-05-21T18:00:00Z" }]) {
      const { container } = show(patch);
      expect(container.innerHTML).toBe("");
      cleanup();
    }
  });

  it("appears at the start and goes at the end on a page left open", () => {
    show({ startsAt: "2027-05-21T18:00:30Z", endsAt: "2027-05-21T18:01:00Z" });
    expect(screen.queryByText(sponsor.text)).toBeNull();
    act(() => vi.advanceTimersByTime(30_100));
    expect(screen.getByText(sponsor.text)).toBeTruthy();
    act(() => vi.advanceTimersByTime(30_100));
    expect(screen.queryByText(sponsor.text)).toBeNull();
  });

  it("links to a page of the shop or an https address, and never anywhere else", () => {
    show({ link: "/events" });
    expect(screen.getByRole("link").getAttribute("href")).toBe("/events");
    cleanup();
    show({ link: "https://example.com/con" });
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://example.com/con");
    cleanup();
    show({ link: "javascript:alert(1)" });
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(sponsor.text)).toBeTruthy();
  });
});

describe("sponsorProblems", () => {
  it("finds what the server would refuse", () => {
    expect(sponsorProblems(null)).toEqual({});
    expect(sponsorProblems(sponsor)).toEqual({});
    expect(sponsorProblems({ ...sponsor, allowed: false })).toHaveProperty("allowed");
    expect(sponsorProblems({ ...sponsor, text: "<b>Sponsor</b>" })).toHaveProperty("text");
    expect(sponsorProblems({ ...sponsor, text: "a".repeat(SPONSOR_MAX_TEXT + 1) })).toHaveProperty("text");
    expect(sponsorProblems({ ...sponsor, link: "http://example.com" })).toHaveProperty("link");
    expect(sponsorProblems({ ...sponsor, startsAt: "2027-05-21T18:00:00Z", endsAt: "2027-05-21T18:00:00Z" })).toHaveProperty("endsAt");
  });
});
