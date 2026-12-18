import { money } from "../format";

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
  computer: string;
  createdAt: string;
}

export const USAGE_WEEKS = 12;
const SIGNUPS_CAP = 1000;
const COMPUTERS: Record<string, string> = { mac: "Mac", windows: "Windows", both: "Mac and Windows" };

const days = (d: number | null) => (d == null ? "–" : `${d} ${d === 1 ? "day" : "days"}`);
export const share = (s: number | null) => (s == null ? "–" : `${Math.round(s * 1000) / 10}%`);
const median = (values: number[]) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** Monday 00:00 of this week, on this computer's clock (the usage reports are by the week starting Monday too). */
function mondayOf(now: Date) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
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
  return {
    total: signups.length,
    capped: signups.length >= SIGNUPS_CAP,
    thisWeek: signups.filter((s) => new Date(s.createdAt).getTime() >= monday).length,
    byComputer: [...byComputer.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([computer, n]) => ({ label: COMPUTERS[computer] ?? computer, n })),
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
  const date = now.toLocaleDateString("en-CA"); // YYYY-MM-DD
  const lines = [`Gleamshelf at Spin Hobby, as of ${date}`];
  if (sales) {
    const w = sales.window;
    const a = sales.allTime;
    lines.push(
      `Last ${windowDays} days: ${w.productsAdded} products listed with Gleamshelf; ${w.productsSold} sold online (${w.units} units, ${money(w.revenueCents)} CAD); median ${days(w.medianDaysToFirstSale)} from listing to first sale.`,
      `All time: ${a.productsAdded} products listed with Gleamshelf; ${a.productsSold} sold online (${a.units} units, ${money(a.revenueCents)} CAD); median ${days(a.medianDaysToFirstSale)} from listing to first sale.`,
      `Share of online revenue in the last ${windowDays} days from Gleamshelf-made products: ${share(sales.revenueInWindow.share)} (${money(sales.revenueInWindow.gleamshelfCents)} of ${money(sales.revenueInWindow.onlineCents)} CAD).`,
      "Online orders only; in-person sales are not included. Revenue is item prices before discounts, shipping and tax.",
    );
  }
  if (usage) {
    const u = usageSummary(usage);
    lines.push(
      `Last ${USAGE_WEEKS} weeks of usage reports: ${u.shops} ${u.shops === 1 ? "shop" : "shops"} reporting, ${u.listings} listings, median ${u.medianSeconds ?? "–"} s per listing.`,
    );
  }
  if (signups) {
    const s = signupSummary(signups, now);
    const by = s.byComputer.map((c) => `${c.label} ${c.n}`).join(", ");
    lines.push(`Sign-ups: ${s.total}${s.capped ? "+" : ""} in total, ${s.thisWeek} this week${by ? ` (${by})` : ""}.`);
  }
  return lines.join("\n");
}
