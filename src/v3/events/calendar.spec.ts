import { describe, expect, it } from "vitest";
import { eventIcs, googleCalendarUrl, icsFileName } from "./calendar";
import type { EventInfo } from "./data";

const expo: EventInfo = {
  name: "Calendar Expo",
  venue: "Stampede Park",
  city: "Calgary, AB",
  start: "2027-04-23",
  end: "2027-04-25",
  link: "https://example.com/expo",
};
const oneDay: EventInfo = { name: "Pop Up", city: "Calgary, AB", start: "2027-06-13", link: "https://example.com/popup" };
const now = new Date("2027-01-02T03:04:05.678Z");

/** The file's lines, with the folded ones put back together as a calendar app does. */
const lines = (e: EventInfo) => eventIcs(e, now).replace(/\r\n /g, "").split("\r\n");
const params = (e: EventInfo) => new URL(googleCalendarUrl(e)).searchParams;

describe("eventIcs", () => {
  it("writes a multi-day event, ending the day after its last day", () => {
    expect(eventIcs(expo, now)).toBe(
      [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Spin Hobby//Events//EN",
        "BEGIN:VEVENT",
        "UID:2027-04-23-calendar-expo@spinhobby.com",
        "DTSTAMP:20270102T030405Z",
        "DTSTART;VALUE=DATE:20270423",
        "DTEND;VALUE=DATE:20270426",
        "SUMMARY:Calendar Expo",
        "LOCATION:Stampede Park\\, Calgary\\, AB",
        "DESCRIPTION:https://example.com/expo",
        "URL:https://example.com/expo",
        "END:VEVENT",
        "END:VCALENDAR",
        "",
      ].join("\r\n"),
    );
  });

  it("ends a one-day event the next day, and leaves out a venue it doesn't have", () => {
    expect(lines(oneDay)).toContain("DTSTART;VALUE=DATE:20270613");
    expect(lines(oneDay)).toContain("DTEND;VALUE=DATE:20270614");
    expect(lines(oneDay)).toContain("LOCATION:Calgary\\, AB");
  });

  it("carries the end over a month, a year and a leap day", () => {
    expect(lines({ ...expo, start: "2026-07-31", end: "2026-08-31" })).toContain("DTEND;VALUE=DATE:20260901");
    expect(lines({ ...oneDay, start: "2026-12-31" })).toContain("DTEND;VALUE=DATE:20270101");
    expect(lines({ ...oneDay, start: "2028-02-28" })).toContain("DTEND;VALUE=DATE:20280229");
  });

  it("escapes commas, semicolons, backslashes and new lines", () => {
    const name = "Toys, Games; More\\Fun\nDay 1\r\nDay 2";
    expect(lines({ ...expo, name })).toContain("SUMMARY:Toys\\, Games\\; More\\\\Fun\\nDay 1\\nDay 2");
  });

  it("folds lines over 75 bytes without cutting a character", () => {
    const name = "アニメ".repeat(30);
    const written = eventIcs({ ...expo, name }, now).split("\r\n");
    for (const line of written) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(lines({ ...expo, name })).toContain(`SUMMARY:${name}`);
  });
});

describe("googleCalendarUrl", () => {
  it("opens the new event page filled in, ending the day after the last day", () => {
    expect(googleCalendarUrl(expo)).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?/);
    expect(Object.fromEntries(params(expo))).toEqual({
      action: "TEMPLATE",
      text: "Calendar Expo",
      dates: "20270423/20270426",
      location: "Stampede Park, Calgary, AB",
      details: "https://example.com/expo",
    });
  });

  it("ends a one-day event the next day", () => {
    expect(params(oneDay).get("dates")).toBe("20270613/20270614");
  });

  it("keeps characters that mean something in a link", () => {
    expect(params({ ...expo, name: "Toys & Games #1 + more" }).get("text")).toBe("Toys & Games #1 + more");
  });
});

describe("icsFileName", () => {
  it("is spin-hobby- and the event's name in plain letters", () => {
    expect(icsFileName(expo)).toBe("spin-hobby-calendar-expo.ics");
    expect(icsFileName({ ...expo, name: "AniRevo (Anime Revolution)" })).toBe("spin-hobby-anirevo-anime-revolution.ics");
  });
});
