import { describe, expect, it } from "vitest";
import { eventIcs, googleCalendarUrl } from "./calendar";
import { EVENTS, eventsFromApi, mergeEvents, type EventInfo } from "./data";

const event = (over: Partial<EventInfo> = {}): EventInfo => ({ name: "Calgary Expo", city: "Calgary, AB", start: "2026-04-23", ...over });

describe("eventsFromApi", () => {
  it("reads the API's answer, leaving out what an event does not have", () => {
    const full = { name: "A", venue: "Hall", city: "Calgary, AB", start: "2027-05-01", end: "2027-05-02", link: "https://a.example/" };
    expect(
      eventsFromApi({ events: [full, { name: " B ", venue: null, city: null, start: "2027-06-01", end: "2027-06-01", link: null }] }),
    ).toEqual([full, { name: "B", city: "", start: "2027-06-01" }]);
  });

  it("takes nothing it cannot show, and no link that is not https", () => {
    for (const body of [null, {}, { events: "x" }, { events: [null, {}, { name: "A" }, { name: "A", start: "soon" }, 5] }])
      expect(eventsFromApi(body)).toEqual([]);
    expect(eventsFromApi({ events: [{ name: "A", start: "2027-05-01", link: "javascript:alert(1)" }] })).toEqual([
      { name: "A", city: "", start: "2027-05-01" },
    ]);
  });
});

describe("mergeEvents", () => {
  it("is the list in the code when Admin has none", () => {
    expect(mergeEvents(EVENTS, [])).toEqual(EVENTS);
  });

  it("puts both in date order, a new year's event of the same name beside the old one", () => {
    const merged = mergeEvents(
      [event(), event({ name: "Otafest", start: "2026-05-15" })],
      [event({ start: "2027-04-22" }), event({ name: "New", start: "2026-05-01" })],
    );
    expect(merged.map((e) => [e.name, e.start])).toEqual([
      ["Calgary Expo", "2026-04-23"],
      ["New", "2026-05-01"],
      ["Otafest", "2026-05-15"],
      ["Calgary Expo", "2027-04-22"],
    ]);
  });

  it("lets Admin's event replace the same one in the code, whatever the case and spacing of its name", () => {
    const fromAdmin = event({ name: "calgary  EXPO", venue: "BMO Centre" });
    expect(mergeEvents([event({ venue: "Stampede Park" })], [fromAdmin])).toEqual([fromAdmin]);
  });
});

it("adds an event without a link to a calendar", () => {
  expect(eventIcs(event())).not.toMatch(/URL|undefined/);
  expect(googleCalendarUrl(event())).not.toMatch(/details|undefined/);
});
