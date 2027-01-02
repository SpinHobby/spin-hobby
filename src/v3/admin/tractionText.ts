import { money } from "../format";
import { shopCalendarToday } from "../../shopTime.js";
import { dayWords } from "./shopTime";

/** The owner's Gleamshelf traction numbers (GleamshelfTraction.tsx): what the API sends, the sums and the plain text to copy. */

export interface Cohort {
  productsAdded: number;
  productsSold: number;
  units: number;
  revenueCents: number;
  medianDaysToFirstSale: number | null;
}

export interface Sales {
  note: string;
  window: Cohort;
  allTime: Cohort;
  revenueInWindow: { gleamshelfCents: number; onlineCents: number; share: number | null };
}

/** GET /gleamshelf/updates/usage: one row per week, newest first. */
export interface UsageWeek {
  week: string;
  shops: number;
  shopNames: string[];
  listings: number;
  medianSecondsPerListing: number | null;
}

/** GET /gleamshelf/signups: one row per address, newest first (the server sends at most 1000). */
export interface Signup {
  id: string;
  email: string;
  shopName: string;
  sells: string;
  computer: string;
  news: boolean;
  /** The last time they sent the form; the list is in this order. */
  consentedAt: string;
  createdAt: string;
  /** Their answer to "How did you hear about Gleamshelf?"; null when they did not say, missing from an older API. */
  heardFrom?: string | null;
}

export const USAGE_WEEKS = 12;
const SIGNUPS_CAP = 1000;
export const SIGNUPS_KEY = ["admin", "gleamshelf-signups"];
const COMPUTERS: Record<string, string> = { mac: "Mac", windows: "Windows", both: "Mac and Windows" };
export const computerName = (computer: string) => COMPUTERS[computer] ?? computer;
/** The form's answers (server HEARD_FROM in gleamshelf-updates/dto/usage.dto.ts). A word this list does not know yet is shown as it is. */
const HEARD_FROM: Record<string, string> = {
  search: "Search",
  friend: "From a friend",
  shop_or_event: "At a shop or event",
  social: "Social media",
  marketplace_group: "A marketplace or sellers' group",
  other: "Somewhere else",
};
export const heardFromName = (answer: string) => HEARD_FROM[answer] ?? answer;

const days = (d: number) => `${d} ${d === 1 ? "day" : "days"}`;
export const share = (s: number | null) => (s == null ? "–" : `${Math.round(s * 1000) / 10}%`);
const median = (values: number[]) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/**
 * The Monday of this week on the shop's calendar (the usage reports are by the week starting Monday, counted on the shop's own computer),
 * as a local Date for day counting with local getters.
 */
function mondayOf(now: Date) {
  const d = shopCalendarToday(now);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/** YYYY-MM-DD of a local calendar Date, the format the usage reports use for their week. */
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Only the reports of the last USAGE_WEEKS calendar weeks, this week included. The API sends the most recent weeks that HAVE a report,
 * so without this an old report (sharing switched on once, months ago) would be summed into "the last 12 weeks".
 */
export function recentWeeks(weeks: UsageWeek[], now = new Date()) {
  const first = mondayOf(now);
  first.setDate(first.getDate() - 7 * (USAGE_WEEKS - 1));
  const from = ymd(first);
  return weeks.filter((w) => w.week >= from);
}

/** "2026-12-14" as "Dec 14", read as a calendar day (no time zone shift). */
export function weekLabel(week: string) {
  return dayWords(week, { month: "short", day: "numeric" });
}

export function usageSummary(weeks: UsageWeek[]) {
  const medians = weeks.map((w) => w.medianSecondsPerListing).filter((m): m is number => m != null);
  const m = median(medians);
  return {
    shops: new Set(weeks.flatMap((w) => w.shopNames)).size,
    listings: weeks.reduce((t, w) => t + w.listings, 0),
    // the middle of the weekly medians (the server keeps no single listing's time)
    medianSeconds: m == null ? null : Math.round(m),
  };
}

export function signupSummary(signups: Signup[], now = new Date()) {
  const monday = mondayOf(now).getTime();
  const byComputer = new Map<string, number>();
  for (const s of signups) byComputer.set(s.computer, (byComputer.get(s.computer) ?? 0) + 1);
  const byAnswer = new Map<string, number>();
  for (const s of signups) if (s.heardFrom) byAnswer.set(s.heardFrom, (byAnswer.get(s.heardFrom) ?? 0) + 1);
  const answers = [...byAnswer.entries()].sort((a, b) => b[1] - a[1]).map(([answer, n]) => `${heardFromName(answer)} ${n}`);
  const notSaid = signups.filter((s) => !s.heardFrom).length;
  return {
    total: signups.length,
    capped: signups.length >= SIGNUPS_CAP,
    thisWeek: signups.filter((s) => new Date(s.createdAt).getTime() >= monday).length,
    byComputer: [...byComputer.entries()].sort((a, b) => b[1] - a[1]).map(([computer, n]) => ({ label: computerName(computer), n })),
    /** "From a friend 4, Search 2, Not said 3"; null with no sign-ups, or from an API older than the question, which does not send the field. */
    heardFrom: signups.some((s) => s.heardFrom !== undefined) ? [...answers, ...(notSaid ? [`Not said ${notSaid}`] : [])].join(", ") : null,
  };
}

/** The headline numbers as plain text, dated, for pasting into an application form or a doc. */
export function applicationText({
  windowDays,
  sales,
  usage,
  signups,
  now = new Date(),
}: {
  windowDays: number;
  sales: Sales | null;
  usage: UsageWeek[] | null;
  signups: Signup[] | null;
  now?: Date;
}) {
  const date = ymd(now);
  // a median with nothing behind it is left out rather than printed as a dash
  const toFirstSale = (d: number | null) => (d == null ? "no sale yet" : `median ${days(d)} from listing to first sale`);
  const lines = [`Gleamshelf at Spin Hobby, as of ${date}`];
  if (sales) {
    const w = sales.window;
    const a = sales.allTime;
    lines.push(
      `Last ${windowDays} days: ${w.productsAdded} products listed with Gleamshelf; ${w.productsSold} sold online (${w.units} units, ${money(w.revenueCents)} CAD); ${toFirstSale(w.medianDaysToFirstSale)}.`,
      `All time: ${a.productsAdded} products listed with Gleamshelf; ${a.productsSold} sold online (${a.units} units, ${money(a.revenueCents)} CAD); ${toFirstSale(a.medianDaysToFirstSale)}.`,
      `Share of online revenue in the last ${windowDays} days from Gleamshelf-made products: ${sales.revenueInWindow.share == null ? "no online sales in that time" : `${share(sales.revenueInWindow.share)} (${money(sales.revenueInWindow.gleamshelfCents)} of ${money(sales.revenueInWindow.onlineCents)} CAD)`}.`,
      "Online orders only; in-person sales are not included. Orders refunded in full are left out. Revenue is item prices before discounts, shipping and tax.",
    );
  }
  if (usage) {
    const u = usageSummary(recentWeeks(usage, now));
    lines.push(
      u.shops
        ? `Last ${USAGE_WEEKS} weeks of usage reports: ${u.shops} ${u.shops === 1 ? "shop" : "shops"} reporting, ${u.listings} listings${u.medianSeconds == null ? "" : `, median ${u.medianSeconds} s per listing`}.`
        : `Last ${USAGE_WEEKS} weeks of usage reports: no shop has reported yet.`,
    );
  }
  if (signups) {
    const s = signupSummary(signups, now);
    const by = s.byComputer.map((c) => `${c.label} ${c.n}`).join(", ");
    lines.push(`Sign-ups: ${s.total}${s.capped ? "+" : ""} in total, ${s.thisWeek} this week${by ? ` (${by})` : ""}.`);
    if (s.heardFrom) lines.push(`How they heard about Gleamshelf: ${s.heardFrom}.`);
  }
  return lines.join("\n");
}
