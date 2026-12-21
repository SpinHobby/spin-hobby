/*
 * The shop's own clock: Calgary. The server counts every shop day on it (src/common/shop-time.ts there), so the admin shows days and
 * dates the same way, wherever the person looking is and whatever time-zone data their browser has. The rule is src/shopTime.js.
 */
import { formatShopTime, shopDay as shopDayAt } from "../../shopTime.js";
// the rules themselves live in src/shopTime.js, where scripts/shop-time.test.mjs tests them
export { dayWords, shopClockTime, shopDayEndIso, shopDayStartIso, shopWhen } from "../../shopTime.js";

/** The shop's day at `date` (now by default), YYYY-MM-DD. */
export const shopDay = (date: Date = new Date()) => shopDayAt(date);

/** "Oct 1, 2026" for a moment, in the shop's time zone, so it shows on the day the server counts it. */
export const shopDate = (iso: string) => formatShopTime(iso, { year: "numeric", month: "short", day: "numeric" });
