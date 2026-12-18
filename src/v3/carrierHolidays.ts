/**
 * The days Canadian couriers don't move parcels, worked out by rule for any year so nobody has to update a list each December. Pure
 * (no settings, no clock): `isCarrierHoliday` answers for one day, `carrierHolidays` lists a year for checking by eye.
 *
 * A holiday on a fixed date that falls on a Saturday or Sunday is observed on the next working day that isn't already a holiday:
 * Christmas on a Saturday is observed Monday the 27th and Boxing Day (Sunday) Tuesday the 28th; Christmas on a Sunday closes
 * Monday the 26th (Boxing Day) and Tuesday the 27th. The Monday holidays are always on a Monday already.
 *
 * Dates are the browser's local calendar days, the same days the delivery estimate counts (format.ts addBusinessDays).
 */

/** "2026-12-25": a calendar day as a key, from local time. */
const key = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** The day of the month of the `nth` (1 = first) `weekday` (0 = Sunday … 6 = Saturday) in month `m` (0 = January). */
function nthWeekday(y: number, m: number, weekday: number, nth: number) {
  const first = new Date(y, m, 1).getDay();
  return 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7;
}

/** Easter Sunday (Western), by the anonymous Gregorian algorithm (Meeus/Jones/Butcher): [month (0 = January), day]. */
function easter(y: number): [number, number] {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month - 1, day];
}

export interface CarrierHoliday {
  /** The day couriers are closed, "2026-12-28". */
  date: string;
  name: string;
}

const cache = new Map<number, CarrierHoliday[]>();

/** Every day couriers are closed in `year` for a holiday (observed dates), in date order. */
export function carrierHolidays(year: number): CarrierHoliday[] {
  const known = cache.get(year);
  if (known) return known;
  const days: { y: number; m: number; d: number; name: string }[] = [];
  const taken = new Set<string>();
  // A fixed-date holiday: moved past weekends and past a holiday already observed that day (Christmas pushes Boxing Day on).
  const fixed = (m: number, d: number, name: string) => {
    const day = new Date(year, m, d);
    while (day.getDay() === 0 || day.getDay() === 6 || taken.has(key(day.getFullYear(), day.getMonth(), day.getDate())))
      day.setDate(day.getDate() + 1);
    days.push({ y: day.getFullYear(), m: day.getMonth(), d: day.getDate(), name });
    taken.add(key(day.getFullYear(), day.getMonth(), day.getDate()));
  };
  const onDay = (m: number, d: number, name: string) => {
    days.push({ y: year, m, d, name });
    taken.add(key(year, m, d));
  };

  // New Year's Day: January 1 (a weekend one is observed the Monday after).
  fixed(0, 1, "New Year's Day");
  // Good Friday: two days before Easter Sunday.
  const [em, ed] = easter(year);
  const goodFriday = new Date(year, em, ed - 2);
  onDay(goodFriday.getMonth(), goodFriday.getDate(), "Good Friday");
  // Victoria Day: the last Monday before May 25 (between May 18 and 24).
  const may24 = new Date(year, 4, 24).getDay();
  onDay(4, 24 - ((may24 - 1 + 7) % 7), "Victoria Day");
  // Canada Day: July 1.
  fixed(6, 1, "Canada Day");
  // Civic holiday (Heritage Day in Alberta): the first Monday of August.
  onDay(7, nthWeekday(year, 7, 1, 1), "Civic Holiday");
  // Labour Day: the first Monday of September.
  onDay(8, nthWeekday(year, 8, 1, 1), "Labour Day");
  // Thanksgiving: the second Monday of October.
  onDay(9, nthWeekday(year, 9, 1, 2), "Thanksgiving");
  // Christmas Day: December 25, then Boxing Day: December 26 (in this order, so Boxing Day moves past an observed Christmas).
  fixed(11, 25, "Christmas Day");
  fixed(11, 26, "Boxing Day");

  const list = days
    .map((h) => ({ date: key(h.y, h.m, h.d), name: h.name }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  cache.set(year, list);
  return list;
}

/** Whether couriers are closed for a holiday on this local calendar day (weekends aren't counted here). */
export function isCarrierHoliday(day: Date) {
  const k = key(day.getFullYear(), day.getMonth(), day.getDate());
  // Boxing Day observed late can't spill into the next year (Dec 26 on a Saturday is observed Monday the 28th at the latest), but a
  // New Year's Day on a weekend is observed in January of the same year, so only `day`'s own year needs checking.
  return carrierHolidays(day.getFullYear()).some((h) => h.date === k);
}
