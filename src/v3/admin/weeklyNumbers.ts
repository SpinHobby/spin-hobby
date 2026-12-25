/*
 * The dashboard's weekly numbers, worked out from the per-day lists of GET /admin/analytics. A week runs Monday to Sunday on the shop's
 * calendar. The API's days are already the shop's own days, so they are only counted here as calendar days and no clock is involved.
 */

/** The shopping steps, as the API names them, in the order a shopper takes them. */
export const STEPS = [
  { key: "visit", label: "Visits" },
  { key: "product_view", label: "Product views" },
  { key: "add_to_cart", label: "Added to cart" },
  { key: "checkout_view", label: "Checkouts opened" },
  { key: "paid", label: "Paid orders" },
] as const;

/** The home page blocks whose clicks are counted, in the page's usual order. */
export const HOME_BLOCKS = [
  { key: "banner", label: "Banner" },
  { key: "wall", label: "Photo wall" },
  { key: "preorders", label: "Pre-orders" },
  { key: "ranking", label: "Weekly ranking" },
  { key: "arrived", label: "Just arrived" },
  { key: "series", label: "Series tiles" },
  { key: "recent", label: "Recently viewed" },
  { key: "under35", label: "Under $35" },
  { key: "fresh", label: "Added this week" },
  { key: "grid", label: "Main grid" },
  { key: "sold", label: "Recently sold" },
] as const;

/** The part of the API's answer the weeks are made from. An older API sends only `daily`. */
export interface DailyNumbers {
  daily: ({ day: string } & Record<(typeof STEPS)[number]["key"], number>)[];
  countingFrom?: string | null;
  homeClicks?: { day: string; block: string; count: number }[];
  homeClicksFrom?: string | null;
}

/** A count per step or block; null: not counted yet that week. */
type Counts = Record<string, number | null>;

export interface WeekRow {
  /** Its Monday and Sunday, YYYY-MM-DD. */
  from: string;
  to: string;
  unfinished: boolean;
  steps: Counts;
  /** The day counting began, when that was after this week's Monday: the week is short. */
  stepsBegan: string | null;
  /** Null when the API does not send clicks per block. */
  clicks: Counts | null;
  clicksBegan: string | null;
}

const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const addDays = (day: string, days: number) => {
  const date = utc(day);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
/** How many days `day` is after its week's Monday. */
const sinceMonday = (day: string) => (utc(day).getUTCDay() + 6) % 7;
const mondayOf = (day: string) => addDays(day, -sinceMonday(day));

/** How many days to ask the API for: `weeks` weeks that start on a Monday, this unfinished one among them (52 stay within its 365). */
export const daysFor = (weeks: number, today: string) => (weeks - 1) * 7 + sinceMonday(today) + 1;

/** The last `weeks` weeks, this one first. */
export function weekRows(numbers: DailyNumbers, weeks: number, today: string): WeekRow[] {
  const totals = new Map<string, number>();
  const add = (day: string, key: string, count: number) => {
    const at = `${mondayOf(day)} ${key}`;
    totals.set(at, (totals.get(at) ?? 0) + count);
  };
  for (const row of numbers.daily) for (const { key } of STEPS) add(row.day, key, row[key]);
  for (const { day, block, count } of numbers.homeClicks ?? []) add(day, block, count);

  // an older API does not say when counting began: the first day it lists is the nearest to it
  const stepsFrom = numbers.countingFrom === undefined ? (numbers.daily[0]?.day ?? null) : numbers.countingFrom;
  const clicksFrom = numbers.homeClicksFrom ?? null;

  return Array.from({ length: weeks }, (_, i) => {
    const from = addDays(mondayOf(today), -7 * i);
    const to = addDays(from, 6);
    const countsOf = (list: readonly { key: string }[], countedFrom: string | null): Counts => {
      const none = countedFrom !== null && countedFrom <= to ? 0 : null;
      return Object.fromEntries(list.map(({ key }) => [key, totals.get(`${from} ${key}`) ?? none]));
    };
    const beganIn = (countedFrom: string | null) => (countedFrom !== null && countedFrom > from && countedFrom <= to ? countedFrom : null);
    return {
      from,
      to,
      unfinished: i === 0,
      steps: countsOf(STEPS, stepsFrom),
      stepsBegan: beganIn(stepsFrom),
      clicks: numbers.homeClicks ? countsOf(HOME_BLOCKS, clicksFrom) : null,
      clicksBegan: beganIn(clicksFrom),
    };
  });
}

/** The weeks as CSV, to keep in a spreadsheet. None of the words in it holds a comma or a quote, so no cell needs quoting. */
export function weeksCsv(rows: WeekRow[]): string {
  const withClicks = rows.some((r) => r.clicks);
  const cells = (list: readonly { key: string }[], counts: Counts | null) => list.map(({ key }) => counts?.[key] ?? "not counted");
  const note = (r: WeekRow) =>
    [
      r.unfinished && "unfinished week",
      r.stepsBegan && `counting began ${r.stepsBegan}`,
      r.clicksBegan && `home page clicks began ${r.clicksBegan}`,
    ]
      .filter(Boolean)
      .join("; ");
  const head = ["Week from", "Week to", "Note", ...STEPS.map((s) => s.label)];
  if (withClicks) head.push(...HOME_BLOCKS.map((b) => `Home page clicks: ${b.label}`));
  const lines = rows.map((r) => [
    r.from,
    r.to,
    note(r),
    ...cells(STEPS, r.steps),
    ...(withClicks ? cells(HOME_BLOCKS, r.clicks) : []),
  ]);
  return [head, ...lines].map((line) => line.join(",")).join("\n");
}
