import { dateWords, shopCalendarToday, shopDay } from "../shopTime.js";
import { isCarrierHoliday } from "./carrierHolidays";
import type { Product, ProductStatus } from "./types";

export type Currency = "CAD" | "USD";

/** Store-wide display settings. Defaults mirror store_settings; replaced by /checkout/config on load. */
export const storeFormat = {
  fxCadUsd: 0.73,
  handlingDaysMin: 2,
  handlingDaysMax: 3,
  freeShippingThresholdCents: 7500,
  shippingStandardCents: 899,
  paypal: false,
};

/** Whether orders over some amount ship free: an amount of 0 means the shop offers no free shipping (the API reads it the same way). */
export const offersFreeShipping = () => storeFormat.freeShippingThresholdCents > 0;

/**
 * How shoppers can pay, for "Secure checkout" lines: "card or PayPal" only when checkout really offers PayPal (it's the payment
 * provider in Admin > Settings and the server has its key; /checkout/config says so), else "card". Until the config loads: "card".
 */
export function paymentLabel() {
  return storeFormat.paypal ? "card or PayPal" : "card";
}

/**
 * The day `days` business days after `from`: Monday to Friday, skipping the days Canadian couriers are closed for a holiday
 * (carrierHolidays.ts: Christmas, Boxing Day, New Year's Day and the rest, worked out for any year).
 */
export function addBusinessDays(from: Date, days: number) {
  const d = new Date(from);
  let left = days;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6 && !isCarrierHoliday(d)) left--;
  }
  return d;
}

/**
 * "Nov 12–17": when an in-stock order placed `now` should arrive, from the shop's handling time plus the courier's business days in
 * transit (the same days checkout shows for Standard and Express), counted from today on the shop's calendar (Calgary), wherever the
 * shopper is. An estimate, said so wherever it's shown.
 */
export function arrivalLabel(transitMin: number, transitMax: number, now = shopCalendarToday()) {
  const { handlingDaysMin: a, handlingDaysMax: b } = storeFormat;
  const first = addBusinessDays(now, a + transitMin);
  const last = addBusinessDays(now, b + transitMax);
  const day = (d: Date) => d.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
  if (day(first) === day(last)) return day(first);
  return first.getMonth() === last.getMonth() ? `${day(first)}–${last.getDate()}` : `${day(first)} – ${day(last)}`;
}

export function handlingLabel() {
  const { handlingDaysMin: a, handlingDaysMax: b } = storeFormat;
  return a === b ? `${a} day${a === 1 ? "" : "s"}` : `${a}–${b} days`;
}

/**
 * A price as shoppers see it, always with its currency so nobody has to guess which dollars these are: "$55.00 CAD". In USD it is
 * "≈ $40.15 USD": only an estimate (the Bank of Canada's latest daily rate, sent by the API in /checkout/config; the backup rate
 * in Settings if the bank can't be reached), because orders are always charged in CAD. `code: false` leaves the code off (a struck-out old price right beside the real one). Staff screens use `money`.
 */
export function price(cents: number | null | undefined, currency: Currency = "CAD", { code = true } = {}) {
  const p = priceParts(cents, currency);
  return code ? `${p.approx ? "≈ " : ""}${p.amount} ${p.code}` : p.amount;
}
/** The pieces of `price`, for showing the currency code smaller than the amount (PriceTag). */
export function priceParts(cents: number | null | undefined, currency: Currency = "CAD") {
  const value = (cents ?? 0) / 100;
  const approx = currency === "USD";
  return { approx, amount: `$${MONEY_DIGITS.format(approx ? value * storeFormat.fxCadUsd : value)}`, code: currency };
}

/** A plain price for staff screens ("$55.00", "US$40.15", "$426,713.15"). Shoppers see `price`, which names the currency. */
export function money(cents: number | null | undefined, currency: Currency = "CAD", fx = storeFormat.fxCadUsd) {
  const value = (cents ?? 0) / 100;
  const converted = currency === "USD" ? value * fx : value;
  return (currency === "USD" ? "US$" : "$") + MONEY_DIGITS.format(converted);
}
// two decimals, with a comma between thousands: stock values and month totals run past $1,000
const MONEY_DIGITS = new Intl.NumberFormat("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-03" | "2027-03-01" → "Mar 2027" */
export function monthLabel(value: string | null | undefined) {
  if (!value) return "TBA";
  const match = /^(\d{4})-(\d{2})/.exec(value);
  if (!match) return value;
  return `${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

const DATE_WORDS = { year: "numeric", month: "short", day: "numeric" } as const;

/**
 * A moment → "Oct 8, 2026" on the shop's clock (Calgary), whoever is looking and wherever they are, so staff and buyers name the same
 * day the shop does: the day an order was placed, an offer ends, a review was written (docs/SHOP-TIME.md).
 */
export function dateLabel(value: string | null | undefined) {
  // a value with no zone (a plain day, or a wall time like "2026-10-01T12:00") is shown as written; an exact time on the shop's clock
  return dateWords(value, DATE_WORDS) ?? "—";
}

/** ISO date → "Oct 20" */
export function dayLabel(value: string | null | undefined) {
  if (!value) return "TBA";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  return `${MONTHS[Number(match[2]) - 1]} ${Number(match[3])}`;
}

export function relativeAge(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** The same as dateLabel: "Oct 8, 2026" on the shop's clock. */
export function shortDate(iso: string | null | undefined) {
  return dateLabel(iso);
}

export function normalizeStatus(status: Product["status"]): ProductStatus {
  if (status === "in" || status === "low" || status === "pre" || status === "out") return status;
  return "out"; // "closed" pre-orders and anything unknown can't be bought
}

/**
 * Each status's colour, and the badge on its photo. Being in stock is the usual case, so it has no badge (2026-11-20): only the exceptions
 * (pre-order, sold out) are marked. Most items are one of a kind, so low stock reads like any in-stock item too.
 */
export const STATUS_META: Record<ProductStatus, { badge: string; color: string }> = {
  in: { badge: "", color: "var(--teal)" },
  low: { badge: "", color: "var(--teal)" },
  pre: { badge: "PRE-ORDER", color: "var(--blue)" },
  out: { badge: "SOLD OUT", color: "var(--muted)" },
};

/**
 * The second half of a pre-order's status line: the last day to order, when there is one still ahead (`today` is the
 * shop's day, "yyyy-mm-dd"). A missing date or one that has passed is never shown: the pre-order is still open, so the
 * line says so instead of "order by TBA" or a day the shopper thinks they missed.
 */
function orderByWords(orderByDate: string | null | undefined, today: string) {
  const day = orderByDate?.slice(0, 10);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today) return "pre-order now";
  return day === today ? "order by today" : `order by ${dayLabel(day)}`;
}

// Copy rules from server/src/lib/status.ts in the handoff.
export function statusLabel(p: Product, today: string = shopDay()) {
  const s = normalizeStatus(p.status);
  const n = p.stockCount;
  switch (s) {
    case "in":
    case "low":
      // a single piece is the shop's usual case and its best reason to buy now, so it is said in words (no badge: see STATUS_META)
      if (n === 1) return `Only 1 left · ships in ${handlingLabel()}`;
      return n ? `${n} in stock · ships in ${handlingLabel()}` : `In stock · ships in ${handlingLabel()}`;
    case "pre":
      if (!p.releaseMonth) {
        const words = orderByWords(p.orderByDate, today);
        return words === "pre-order now" ? "Pre-order · release date to be announced" : `Release date to be announced · ${words}`;
      }
      return `Release ${monthLabel(p.releaseMonth)} · ${orderByWords(p.orderByDate, today)}`;
    case "out":
      return p.status === "closed" ? "Pre-order closed" : "Sold out · restock alerts available";
  }
}

export function statusShort(p: Product) {
  const s = normalizeStatus(p.status);
  switch (s) {
    case "in":
    case "low":
      if (p.stockCount === 1) return "Only 1 left";
      return p.stockCount ? `${p.stockCount} in stock` : "In stock";
    case "pre":
      return p.releaseMonth ? `Pre-order · ${monthLabel(p.releaseMonth)}` : "Pre-order";
    case "out":
      return "Sold out";
  }
}

export function discountPct(p: Product) {
  if (!p.compareAtCents || p.compareAtCents <= p.priceCents) return 0;
  return Math.round((1 - p.priceCents / p.compareAtCents) * 100);
}

/** What to call someone in greetings: their first name, else the start of their email. */
export function greetingName(user: { firstName?: string | null; email: string } | null | undefined) {
  if (!user) return "";
  if (user.firstName) return user.firstName;
  const local = user.email.split("@")[0].split(/[._+-]/)[0] || user.email.split("@")[0];
  return local.charAt(0).toUpperCase() + local.slice(1);
}

export function initials(email: string | null | undefined) {
  if (!email) return "SH";
  const name = email
    .split("@")[0]
    .replace(/[^a-zA-Z]/g, " ")
    .trim()
    .split(/\s+/);
  return ((name[0]?.[0] ?? "S") + (name[1]?.[0] ?? name[0]?.[1] ?? "H")).toUpperCase();
}
