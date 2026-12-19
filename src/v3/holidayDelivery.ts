/**
 * "Will it arrive before Christmas?", worked out from the same delivery estimate the product page shows (format.ts addBusinessDays:
 * the shop's handling days plus the courier's business days, skipping weekends and carrier holidays). Only from December 1 to 24;
 * there is no setting to remember each year. HolidayNotice.tsx turns the answer into a sentence.
 */
import { shopCalendarToday } from "../shopTime.js";
import { addBusinessDays, storeFormat } from "./format";
import { SHOP_TRANSIT } from "./shopTransit";

/**
 * One way to ship, cheapest first: its name and the fewest and most business days it takes in transit (null: we don't know, so promise
 * nothing). A courier that gives a single figure has the same minimum and maximum.
 */
export interface DeliveryChoice {
  name: string;
  transitMinDays: number | null;
  transitMaxDays: number | null;
}

/**
 * The shop's own Standard and Express, from SHOP_TRANSIT (shopTransit.ts), the same days the product page's "arrives around" line and
 * checkout's flat options show. Those days are for Canada: the shop has no transit figure for the US, so nothing here is promised for
 * US addresses.
 */
export const SHOP_CHOICES: DeliveryChoice[] = [
  { name: "Standard", transitMinDays: SHOP_TRANSIT.standard.min, transitMaxDays: SHOP_TRANSIT.standard.max },
  { name: "Express", transitMinDays: SHOP_TRANSIT.express.min, transitMaxDays: SHOP_TRANSIT.express.max },
];

export type ChristmasOutlook =
  /** The cheapest way's whole estimate is by December 24. */
  | { kind: "in-time"; choice: string }
  /**
   * The cheapest way's estimate runs past December 24 (`cheapestLate`: all of it does), but all of `choice`'s (a faster one) is by then.
   */
  | { kind: "choose"; cheapest: string; cheapestLate: boolean; choice: string }
  /** No way's whole estimate is by December 24, but `choice`'s starts by then: it might make it, with no promise. */
  | { kind: "maybe"; choice: string }
  /** Every way's whole estimate is after December 24. */
  | { kind: "after" };

/**
 * Whether an in-stock order placed `now` arrives by Christmas Eve with each of `choices` (cheapest first), judged on the same first and
 * last days the estimate shows, so the sentence never disagrees with the dates above it. Null outside December 1–24, with no choices, or
 * when an unknown transit time means we can't say.
 */
export function christmasOutlook(
  choices: DeliveryChoice[],
  now = shopCalendarToday(), // the shop's today (Calgary), the day it ships from, wherever the shopper is
  handlingMin = storeFormat.handlingDaysMin,
  handlingMax = storeFormat.handlingDaysMax,
): ChristmasOutlook | null {
  if (now.getMonth() !== 11 || now.getDate() > 24 || !choices.length) return null;
  const christmasEve = new Date(now.getFullYear(), 11, 24, 23, 59, 59, 999);
  const known = (c: DeliveryChoice) => c.transitMinDays != null && c.transitMaxDays != null;
  const first = (c: DeliveryChoice) => addBusinessDays(now, handlingMin + c.transitMinDays!);
  const last = (c: DeliveryChoice) => addBusinessDays(now, handlingMax + c.transitMaxDays!);
  const inTime = (c: DeliveryChoice) => known(c) && last(c) <= christmasEve;
  const [cheapest, ...faster] = choices;
  if (inTime(cheapest!)) return { kind: "in-time", choice: cheapest!.name };
  const quicker = faster.find(inTime);
  if (quicker)
    return {
      kind: "choose",
      cheapest: cheapest!.name,
      cheapestLate: known(cheapest!) && first(cheapest!) > christmasEve,
      choice: quicker.name,
    };
  // From here on the sentence speaks for every option, so an unknown one (which might be in time) means we say nothing.
  if (!choices.every(known)) return null;
  const chances = choices.filter((c) => first(c) <= christmasEve);
  if (!chances.length) return { kind: "after" };
  const best = chances.reduce((a, b) => (last(b) < last(a) ? b : a));
  return { kind: "maybe", choice: best.name };
}

/** A delivery option's name, the same in checkout's list, its summary and the holiday notice: "Canada Post · Xpresspost"; the shop's own flat options are just "Standard" / "Express". */
export const deliveryOptionName = (o: { carrier: string; service: string }) =>
  o.carrier === "Spin Hobby" ? o.service : `${o.carrier} · ${o.service}`;

/**
 * Checkout's delivery options as choices: a courier's own days when it gives them (live rates, Canada or the US), the shop's usual
 * days for its flat Standard and Express to a Canadian address (the same as checkout's optionTime), and unknown otherwise.
 */
export function checkoutChoices(
  options: { id: string; carrier: string; service: string; days: number | null }[],
  country: "CA" | "US",
): DeliveryChoice[] {
  return options.map((o) => {
    const name = deliveryOptionName(o);
    if (o.days != null) return { name, transitMinDays: o.days, transitMaxDays: o.days };
    const flat =
      country !== "CA" ? null : o.id.endsWith("express") ? SHOP_CHOICES[1]! : o.carrier === "Spin Hobby" ? SHOP_CHOICES[0]! : null;
    return { name, transitMinDays: flat?.transitMinDays ?? null, transitMaxDays: flat?.transitMaxDays ?? null };
  });
}
