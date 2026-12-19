/*
 * The shop's own time zone: Calgary. The server counts every shop day in it (SHOP_TIME_ZONE in src/config/shop.config.ts there),
 * so the admin shows days and dates the same way, wherever the person looking is.
 */
export const SHOP_TIME_ZONE = "America/Edmonton";

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: SHOP_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: SHOP_TIME_ZONE, year: "numeric", month: "short", day: "numeric" });

/** The shop's day at `date` (now by default), YYYY-MM-DD. */
export const shopDay = (date: Date = new Date()) => dayFormat.format(date);

/** "Oct 1, 2026" for a moment, in the shop's time zone, so it shows on the day the server counts it. */
export const shopDate = (iso: string) => dateFormat.format(new Date(iso));
