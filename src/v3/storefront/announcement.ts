// The owner's top-bar message (Admin > Homepage > Page layout): when it shows, where its link may go, how the time left reads, and
// what the server would refuse. The bar itself is AnnouncementBar.tsx; the fields are admin/AnnouncementFields.tsx.
import { useEffect, useState } from "react";
import { adTiming } from "../../components/shop/adRules";
import { ANNOUNCEMENT_MAX_TEXT, SPONSOR_MAX_TEXT, type BarLine, type Sponsor } from "./layout";

/** The longest the bar waits before looking at the clock again: a long timer can run late after a computer sleeps, so a page left
 *  open overnight still changes within a minute of the start or the end. */
const MAX_WAIT = 60_000;

/**
 * Where an announcement's link goes, checked again here although the server already did: a path on this site opens in the shop,
 * an https:// address as a plain link; anything else (javascript:, //elsewhere) is no link at all.
 */
export function announcementHref(link: string | null | undefined): { path: string } | { url: string } | null {
  if (!link) return null;
  // the characters the server refuses too (bar-line.ts there), so the admin marks the field instead of failing on Save
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f<>"`]/.test(link)) return null;
  if (/^\/(?![/\\])/.test(link)) return { path: link };
  try {
    const url = new URL(link);
    return url.protocol === "https:" && !url.username && !url.password ? { url: url.href } : null;
  } catch {
    return null;
  }
}

/** Whether the text has something to read: text of only spaces and invisible characters (zero-width spaces, direction marks) is
 *  no message, as the server stores it. */
export const announcementHasText = (text: string | null | undefined): boolean => !!text && /[^\s\p{Cf}]/u.test(text);

/** The text as the server stores it (bar-line.ts there): one line (control characters, tabs and line breaks become one
 *  space), without direction marks or overrides (they would flip the words after them), trimmed. The admin counts and checks
 *  this, so a pasted line break or tab does not make the count disagree with what is saved. */
export const announcementCleanText = (text: string): string =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\s]+/g, " ")
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();

/** Whether the announcement (or the sponsor badge) shows at `now`: inside its dates, decided as the home banner's ads are (adTiming). */
export function announcementLive<T extends BarLine>(a: T | null | undefined, now = new Date()): a is T {
  return !!a && announcementHasText(a.text) && adTiming({ starts_at: a.startsAt, ends_at: a.endsAt }, now) === "live";
}

/**
 * The announcement (or the sponsor badge) while it is live, else null. Re-checks itself at the start and at the end, so a page left
 * open switches to the message when it begins and back to the free-shipping line when it ends, without a reload.
 */
export function useLiveAnnouncement<T extends BarLine>(a: T | null | undefined): T | null {
  const [now, setNow] = useState(() => new Date());
  const startsAt = a?.startsAt ? Date.parse(a.startsAt) : NaN;
  const endsAt = a?.endsAt ? Date.parse(a.endsAt) : NaN;
  useEffect(() => {
    const at = Date.now();
    const next = [startsAt, endsAt].filter((t) => t > at).sort((x, y) => x - y)[0];
    if (next === undefined) return;
    const timer = window.setTimeout(() => setNow(new Date()), Math.min(next - at + 50, MAX_WAIT));
    return () => window.clearTimeout(timer);
  }, [startsAt, endsAt, now]);
  return announcementLive(a, now) ? a : null;
}

/** The longest link the server takes (bar-line.ts there). */
const ANNOUNCEMENT_MAX_LINK = 500;

const two = (n: number) => String(n).padStart(2, "0");

/** "2d 04h 12m 09s" (seconds left out for shoppers who ask for less motion). Always the same width for the same number of days.
 *  Without seconds the minutes round up, so the last minute reads "00h 01m", never "00h 00m" while time is left. */
export function timeLeft(ms: number, seconds: boolean): string {
  const total = Math.max(0, seconds ? Math.floor(ms / 1000) : Math.ceil(ms / 60_000) * 60);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${d ? `${d}d ` : ""}${two(h)}h ${two(m)}m${seconds ? ` ${two(s)}s` : ""}`;
}

/** What is wrong with an announcement (or a sponsor badge, with its own `maxText`), field by field, as the server would refuse it
 *  (bar-line.ts there); empty when it is fine. */
export function announcementProblems(
  a: BarLine | null | undefined,
  maxText = ANNOUNCEMENT_MAX_TEXT,
): Partial<Record<"text" | "link" | "endsAt", string>> {
  if (!a) return {};
  const problems: Partial<Record<"text" | "link" | "endsAt", string>> = {};
  const text = announcementCleanText(a.text);
  if (/[<>]/.test(text)) problems.text = "Plain words only: < and > are not allowed.";
  else if (text.length > maxText) problems.text = `At most ${maxText} characters.`;
  if (a.link && a.link.length > ANNOUNCEMENT_MAX_LINK) problems.link = `At most ${ANNOUNCEMENT_MAX_LINK} characters.`;
  else if (a.link && !announcementHref(a.link))
    problems.link = "A page of the shop (starting with /) or an address starting with https://.";
  if (a.startsAt && a.endsAt && Date.parse(a.endsAt) <= Date.parse(a.startsAt)) problems.endsAt = "The end must be after the start.";
  return problems;
}

/** The same for the sponsor badge, which also needs the tick that the event has allowed it. */
export function sponsorProblems(s: Sponsor | null | undefined): Partial<Record<"text" | "link" | "endsAt" | "allowed", string>> {
  const problems = announcementProblems(s, SPONSOR_MAX_TEXT);
  return s && !s.allowed ? { ...problems, allowed: "Tick this to save the badge." } : problems;
}
