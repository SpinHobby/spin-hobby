/**
 * "Will it arrive before Christmas?", worked out from the same delivery estimate the product page shows (format.ts addBusinessDays:
 * the shop's handling days plus the courier's business days, skipping weekends and carrier holidays). Only from December 1 to 24;
 * there is no setting to remember each year. HolidayNotice.tsx turns the answer into a sentence.
 */
import { addBusinessDays, storeFormat } from "./format";

/** One way to ship, cheapest first: its name and the most business days it takes in transit (null: we don't know, so promise nothing). */
export interface DeliveryChoice {
  name: string;
  transitMaxDays: number | null;
}

/**
 * The shop's own Standard and Express, the same business days as the product page's "arrives around" line (STANDARD_TRANSIT 5–7 and
 * EXPRESS_TRANSIT 2–3 in storefront/ProductPage.tsx) and checkout's flat options ("5–7 business days", "2–3 business days"). Those days
 * are for Canada: the shop has no transit figure for the US, so nothing here is promised for US addresses.
 */
export const SHOP_CHOICES: DeliveryChoice[] = [
  { name: "Standard", transitMaxDays: 7 },
  { name: "Express", transitMaxDays: 3 },
];

export type ChristmasOutlook =
  /** The cheapest way arrives by December 24. */
  | { kind: "in-time"; choice: string }
  /** The cheapest way may not, but `choice` (a faster one) does. */
  | { kind: "choose"; cheapest: string; choice: string }
  /** No way arrives by December 24. */
  | { kind: "after" };

/**
 * Whether an in-stock order placed `now` arrives by Christmas Eve with each of `choices` (cheapest first), judged on the latest day of
 * each estimate so the promise holds. Null outside December 1–24, with no choices, or when an unknown transit time means we can't say.
 */
export function christmasOutlook(
  choices: DeliveryChoice[],
  now = new Date(),
  handlingMax = storeFormat.handlingDaysMax,
): ChristmasOutlook | null {
  if (now.getMonth() !== 11 || now.getDate() > 24 || !choices.length) return null;
  const christmasEve = new Date(now.getFullYear(), 11, 24, 23, 59, 59, 999);
  const inTime = (c: DeliveryChoice) => c.transitMaxDays != null && addBusinessDays(now, handlingMax + c.transitMaxDays) <= christmasEve;
  const [cheapest, ...faster] = choices;
  if (inTime(cheapest!)) return { kind: "in-time", choice: cheapest!.name };
  const quicker = faster.find(inTime);
  if (quicker) return { kind: "choose", cheapest: cheapest!.name, choice: quicker.name };
  return choices.every((c) => c.transitMaxDays != null) ? { kind: "after" } : null;
}

/**
 * Checkout's delivery options as choices: a courier's own days when it gives them (live rates, Canada or the US), the shop's usual
 * days for its flat Standard and Express to a Canadian address (the same as checkout's optionTime), and unknown otherwise.
 */
export function checkoutChoices(
  options: { id: string; carrier: string; service: string; days: number | null }[],
  country: "CA" | "US",
): DeliveryChoice[] {
  return options.map((o) => ({
    name: o.carrier === "Spin Hobby" ? o.service : `${o.carrier} ${o.service}`,
    transitMaxDays:
      o.days != null
        ? o.days
        : country !== "CA"
          ? null
          : o.id.endsWith("express")
            ? SHOP_CHOICES[1]!.transitMaxDays
            : o.carrier === "Spin Hobby"
              ? SHOP_CHOICES[0]!.transitMaxDays
              : null,
  }));
}
