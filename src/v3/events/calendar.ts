// "Add to calendar" on the events page: an event as an .ics file (Apple Calendar, Outlook, most phones) and as a link that opens
// Google Calendar's "new event" page filled in. Both are all-day entries.

import type { EventInfo } from "./data";

/** "2026-04-26" → "20260426", how both formats write a day. */
const compactDay = (day: string) => day.replace(/-/g, "");

/** The day after `day`, both YYYY-MM-DD. Counted in UTC, so no clock change can move it. */
function dayAfter(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** The first day and the day AFTER the last one: both formats leave the end day out (RFC 5545), so a one-day event ends the next day. */
const allDayRange = (e: EventInfo) => ({ from: compactDay(e.start), until: compactDay(dayAfter(e.end ?? e.start)) });

/** "Genesis Centre, Calgary, AB": with commas, as a map search reads it. */
const where = (e: EventInfo) => [e.venue, e.city].filter(Boolean).join(", ");

/** "AniRevo (Anime Revolution)" → "anirevo-anime-revolution". */
function slug(name: string) {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return words || "event"; // a name with no plain letters or numbers in it
}

/** Text inside an .ics: backslashes, commas, semicolons and new lines have a meaning there, so they are escaped. */
const icsText = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r\n|\r|\n/g, "\\n");

/** An .ics line holds at most 75 bytes; a longer one goes on in the next line, which starts with a space. */
function foldLine(line: string) {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let current = "";
  let bytes = 0;
  // by character, so one that takes several bytes is never cut in half
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      lines.push(current);
      current = " ";
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  return [...lines, current].join("\r\n");
}

/** The event as the text of an .ics file. `now` is when the file was made, which the format asks for. */
export function eventIcs(e: EventInfo, now = new Date()) {
  const { from, until } = allDayRange(e);
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Spin Hobby//Events//EN",
    "BEGIN:VEVENT",
    // the same event always has the same id, so adding it twice updates the entry instead of doubling it
    `UID:${e.start}-${slug(e.name)}@spinhobby.com`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${from}`,
    `DTEND;VALUE=DATE:${until}`,
    `SUMMARY:${icsText(e.name)}`,
    `LOCATION:${icsText(where(e))}`,
    // the link twice: not every calendar shows the URL field
    ...(e.link ? [`DESCRIPTION:${icsText(e.link)}`, `URL:${e.link}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map((line) => `${foldLine(line)}\r\n`).join("");
}

/** Google Calendar's "new event" page with the event filled in. */
export function googleCalendarUrl(e: EventInfo) {
  const { from, until } = allDayRange(e);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: e.name,
    dates: `${from}/${until}`,
    location: where(e),
    ...(e.link && { details: e.link }),
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** "spin-hobby-calgary-expo.ics" */
export const icsFileName = (e: EventInfo) => `spin-hobby-${slug(e.name)}.ics`;

/** Saves the event as an .ics file, made here in the browser. */
export function downloadIcs(e: EventInfo) {
  const url = URL.createObjectURL(new Blob([eventIcs(e)], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = icsFileName(e);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // let the download start first
}
