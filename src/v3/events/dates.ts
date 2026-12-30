import type { EventInfo } from "./data";
import { shopDay } from "../../shopTime.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function parts(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) } : null;
}

/** "2026-04-23", "2026-04-26" → "April 23–26, 2026"; one day → "April 4, 2026". */
export function eventDateLabel(start: string, end?: string) {
  const s = parts(start);
  if (!s) return start;
  const e = end && end !== start ? parts(end) : null;
  if (!e) return `${MONTHS[s.m]} ${s.d}, ${s.y}`;
  if (s.y === e.y && s.m === e.m) return `${MONTHS[s.m]} ${s.d}–${e.d}, ${s.y}`;
  if (s.y === e.y) return `${MONTHS[s.m]} ${s.d} – ${MONTHS[e.m]} ${e.d}, ${s.y}`;
  return `${MONTHS[s.m]} ${s.d}, ${s.y} – ${MONTHS[e.m]} ${e.d}, ${e.y}`;
}

/** Short form for tight spaces: "Apr 23–26". */
export function eventDateShort(start: string, end?: string) {
  const s = parts(start);
  if (!s) return start;
  const mon = (i: number) => MONTHS[i].slice(0, 3);
  const e = end && end !== start ? parts(end) : null;
  if (!e) return `${mon(s.m)} ${s.d}`;
  return s.m === e.m ? `${mon(s.m)} ${s.d}–${e.d}` : `${mon(s.m)} ${s.d} – ${mon(e.m)} ${e.d}`;
}

/** Today on the shop's calendar (Calgary) as YYYY-MM-DD: an event's days are the shop's days, wherever the visitor is. */
export const todayISO = () => shopDay();

/** An event is over once its last day is before today. */
export const isPastEvent = (e: Pick<EventInfo, "start" | "end">, today = todayISO()) => (e.end ?? e.start) < today;

/**
 * The home page's proof that the shop goes to conventions: the events of the last twelve months, newest first, with the words that
 * say when ("in 2026" when they all fall in one year, else "in the past year"). With none in the last twelve months, the last year
 * that had any, labelled with that year. So the proof does not vanish on January 1, and the label is always true.
 */
export function recentPastEvents(events: EventInfo[], today = todayISO()): { events: EventInfo[]; label: string } {
  const past = events.filter((e) => isPastEvent(e, today)).reverse();
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const recent = past.filter((e) => (e.end ?? e.start) >= yearAgo);
  const years = new Set(recent.map((e) => e.start.slice(0, 4)));
  // "in 2026" must count all of 2026, not only the part still inside the window (on 2027-07-01 that would say 11 instead of 17)
  if (recent.length && years.size === 1) {
    const year = [...years][0];
    return { events: past.filter((e) => e.start.startsWith(year)), label: `in ${year}` };
  }
  if (recent.length) return { events: recent, label: "in the past year" };
  const lastYear = past[0]?.start.slice(0, 4);
  return { events: past.filter((e) => e.start.startsWith(lastYear ?? "-")), label: lastYear ? `in ${lastYear}` : "" };
}

/** "Genesis Centre · Calgary, AB", whichever parts exist. */
export const eventPlace = (e: Pick<EventInfo, "venue" | "city">) => [e.venue, e.city].filter(Boolean).join(" · ");

/** How many events, cities and provinces: the page's proof that the shop is a real convention seller, counted from the list itself. */
export function eventCounts(events: EventInfo[]) {
  const cities = new Set(events.map((e) => e.city));
  const provinces = new Set(events.map((e) => e.city.split(",").pop()?.trim()).filter(Boolean));
  return { events: events.length, cities: cities.size, provinces: provinces.size };
}
