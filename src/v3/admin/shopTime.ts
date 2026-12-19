/*
 * The shop's own clock: Calgary. The server counts every shop day on it (src/common/shop-time.ts there), so the admin shows days and
 * dates the same way, wherever the person looking is and whatever time-zone data their browser has. The rule is src/shopTime.js.
 */
import { SHOP_TIME_LABEL, formatShopTime, shopDay as shopDayAt } from "../../shopTime.js";
export { shopDayEndIso, shopDayStartIso } from "../../shopTime.js";

/** The shop's day at `date` (now by default), YYYY-MM-DD. */
export const shopDay = (date: Date = new Date()) => shopDayAt(date);

/** "Oct 1, 2026" for a moment, in the shop's time zone, so it shows on the day the server counts it. */
export const shopDate = (iso: string) => formatShopTime(iso, { year: "numeric", month: "short", day: "numeric" });

/** "Dec 18, 11:30 p.m. Calgary time" for a moment: a date and time staff read, on the shop's clock and saying so. */
export const shopWhen = (iso: string) =>
  `${formatShopTime(iso, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ${SHOP_TIME_LABEL}`;

/** "11:30 p.m. Calgary time" for a moment within the day, e.g. when a code expires. */
export const shopClockTime = (iso: string | number) => `${formatShopTime(iso, { hour: "numeric", minute: "2-digit" })} ${SHOP_TIME_LABEL}`;

/** A plain day (YYYY-MM-DD, a calendar day with no time zone) in words, e.g. dayWords("2026-12-14", { month: "short", day: "numeric" }) → "Dec 14". */
export function dayWords(day: string, options: Intl.DateTimeFormatOptions) {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  return new Intl.DateTimeFormat("en-CA", { ...options, timeZone: "UTC" }).format(Date.UTC(y, m - 1, d));
}
