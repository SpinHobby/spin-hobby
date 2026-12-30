// Shop time: the wall clock in Calgary, worked out the same way whatever time-zone data the visitor's browser (or the build's
// Node) carries. Plain JavaScript (with shopTime.d.ts beside it) so the app and the build scripts (scripts/generate-seo.mjs) can
// both import it.
//
// Alberta stopped changing its clocks in 2026 (Bill 31): they went forward on 2026-03-08 and stayed there, so the shop is at UTC-6
// all year from that moment on (tz release 2026c records it). Older time-zone data, which a visitor's browser or a build machine
// may well carry, puts Calgary back on UTC-7 from 2026-11-01. So the rule is written down here instead of trusted to the data: from
// SHOP_FIXED_SINCE on, the offset is SHOP_FIXED_OFFSET_MINUTES; before it, the runtime's own data for the zone.
//
// The API has the same rule, with the same two values, in src/common/shop-time.ts (its docs/SHOP-TIME.md explains it); a test on
// each side (here scripts/shop-time.test.mjs) checks them against the value written in both. SHOP_TIME_ZONE is the one place to
// change the shop's zone, on both sides together.

/** The shop's time zone: Calgary (America/Edmonton is the IANA name for Alberta). */
export const SHOP_TIME_ZONE = "America/Edmonton";

/** The moment Alberta's clocks last changed (2 a.m. MST on 2026-03-08). From then on the shop is at SHOP_FIXED_OFFSET_MINUTES. */
export const SHOP_FIXED_SINCE = "2026-03-08T09:00:00Z";

/** The shop's offset from UTC since SHOP_FIXED_SINCE, in minutes (negative: behind UTC). */
export const SHOP_FIXED_OFFSET_MINUTES = -360;

/** How the shop's time is named wherever a time is shown: no zone abbreviation (the data disagree on MST, MDT and CST). */
export const SHOP_TIME_LABEL = "Calgary time";

const FIXED_SINCE_MS = SHOP_FIXED_SINCE === null ? Infinity : Date.parse(SHOP_FIXED_SINCE);
const FIXED_OFFSET_MS = SHOP_FIXED_OFFSET_MINUTES * 60_000;

let runtimeWall;
/** The runtime's own offset for SHOP_TIME_ZONE at `at` (ms since 1970), in ms: its bundled data, possibly stale after the change. */
export function runtimeOffset(at) {
  runtimeWall ??= new Intl.DateTimeFormat("en-US", {
    timeZone: SHOP_TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const part = Object.fromEntries(runtimeWall.formatToParts(new Date(at)).map((p) => [p.type, Number(p.value)]));
  const wall = Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
  return wall - Math.floor(at / 1000) * 1000;
}

/** The shop's offset from UTC at `at`, in ms: the rule's from SHOP_FIXED_SINCE on, the runtime's before it. */
export const shopOffset = (at, runtime = runtimeOffset) => (at >= FIXED_SINCE_MS ? FIXED_OFFSET_MS : runtime(at));

const ms = (at) => (typeof at === "number" ? at : typeof at === "string" ? Date.parse(at) : at.getTime());

/** A Date whose UTC fields read the shop's wall clock at `at` (read it with getUTC… or format it with timeZone "UTC"). */
export function shopWallDate(at, runtime) {
  const t = ms(at);
  return new Date(t + shopOffset(t, runtime));
}

/** The moment the shop's wall clock reads this date and time (month 1 to 12). */
export function shopWallToInstant(year, month, day, hour = 0, minute = 0, runtime) {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // a first guess with the offset at the wall time read as UTC, then again at the moment guessed (they differ only near a change)
  const guess = wall - shopOffset(wall, runtime);
  return new Date(wall - shopOffset(guess, runtime));
}

/** The shop's day at `at` (now by default), YYYY-MM-DD. */
export const shopDay = (at = Date.now(), runtime) => shopWallDate(at, runtime).toISOString().slice(0, 10);

/** The shop's date and time at `at`, "YYYY-MM-DDTHH:MM" (the value of a datetime-local field). */
export const shopDateTime = (at, runtime) => shopWallDate(at, runtime).toISOString().slice(0, 16);

/** "2026-12-24T18:00" on the shop's clock → the exact moment, as ISO. Null for an empty or unreadable value. */
export function shopDateTimeToIso(local, runtime) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local ?? "");
  if (!m) return null;
  return shopWallToInstant(+m[1], +m[2], +m[3], +m[4], +m[5], runtime).toISOString();
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})/;

/** "2026-12-24" → the moment that day starts on the shop's clock (00:00), as ISO. Null for an empty or unreadable day. */
export function shopDayStartIso(day, runtime) {
  const m = DAY.exec(day ?? "");
  return m ? shopWallToInstant(+m[1], +m[2], +m[3], 0, 0, runtime).toISOString() : null;
}

/** "2026-12-24" → the last second of that day on the shop's clock (23:59:59), as ISO. Null for an empty or unreadable day. */
export function shopDayEndIso(day, runtime) {
  const m = DAY.exec(day ?? "");
  return m ? new Date(shopWallToInstant(+m[1], +m[2], +m[3], 23, 59, runtime).getTime() + 59_000).toISOString() : null;
}

/**
 * "2026-12-24" → midnight at the end of that day on the shop's clock (00:00 on Dec 25), as ISO: the moment from which the API refuses
 * a pre-order with that order-by day. Null for an empty or unreadable day.
 */
export function shopNextDayStartIso(day, runtime) {
  const m = DAY.exec(day ?? "");
  return m ? shopWallToInstant(+m[1], +m[2], +m[3] + 1, 0, 0, runtime).toISOString() : null;
}

/**
 * Today on the shop's calendar as a local Date at noon, for day counting with local getters (getDate, getDay, setDate): the
 * delivery estimate counts business days from the shop's today, wherever the shopper is.
 */
export function shopCalendarToday(at = Date.now()) {
  const d = shopWallDate(at);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12);
}

/**
 * `at` in words on the shop's clock: formatShopTime(at, { month: "short", day: "numeric" }) → "Dec 18". Any timeZone or
 * timeZoneName in the options is ignored: add SHOP_TIME_LABEL where the zone needs naming.
 */
export function formatShopTime(at, options, locale = "en-CA") {
  const fields = { ...options, timeZone: "UTC" };
  delete fields.timeZoneName;
  return new Intl.DateTimeFormat(locale, fields).format(shopWallDate(at));
}

/** "Dec 18, 11:30 p.m. Calgary time" for a moment: a date and time staff read, on the shop's clock and saying so. */
export const shopWhen = (at) =>
  `${formatShopTime(at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ${SHOP_TIME_LABEL}`;

/** "11:30 p.m. Calgary time" for a moment within the day, e.g. when a code expires. */
export const shopClockTime = (at) => `${formatShopTime(at, { hour: "numeric", minute: "2-digit" })} ${SHOP_TIME_LABEL}`;

/**
 * The day a value with no zone names, YYYY-MM-DD: a plain day ("2026-12-14") or a wall time ("2026-12-14T12:00") is already a day on
 * the shop's calendar, so it is shown as written and never moved by a clock. null for anything else (an exact time, with Z or an offset).
 */
export function plainDay(value) {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ][\d:.]+)?$/.exec(String(value ?? ""));
  return match ? match[1] : null;
}

/** A plain day (YYYY-MM-DD) in words as written: dayWords("2026-12-14", { month: "short", day: "numeric" }) → "Dec 14". Not a day: as given. */
export function dayWords(day, options, locale = "en-CA") {
  const [y, m, d] = String(day).split("-").map(Number);
  if (!y || !m || !d) return day;
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(Date.UTC(y, m - 1, d));
}

/** A stored date in words: a value with no zone as written (plainDay), an exact time on the shop's clock, null when empty or unreadable. */
export function dateWords(value, options, locale = "en-CA") {
  if (!value) return null;
  const day = plainDay(value);
  if (day) return dayWords(day, options, locale);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : formatShopTime(at, options, locale);
}
