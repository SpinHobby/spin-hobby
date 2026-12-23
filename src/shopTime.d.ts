/** Types for shopTime.js (see the rule there). */
export const SHOP_TIME_ZONE: string;
export const SHOP_FIXED_SINCE: string | null;
export const SHOP_FIXED_OFFSET_MINUTES: number;
export const SHOP_TIME_LABEL: string;

/** How far a clock is ahead of UTC at a moment (ms since 1970), in milliseconds. */
export type ZoneOffset = (at: number) => number;
type Moment = Date | string | number;

export const runtimeOffset: ZoneOffset;
export function shopOffset(at: number, runtime?: ZoneOffset): number;
export function shopWallDate(at: Moment, runtime?: ZoneOffset): Date;
export function shopWallToInstant(year: number, month: number, day: number, hour?: number, minute?: number, runtime?: ZoneOffset): Date;
export function shopDay(at?: Moment, runtime?: ZoneOffset): string;
export function shopDateTime(at: Moment, runtime?: ZoneOffset): string;
export function shopDateTimeToIso(local: string | null | undefined, runtime?: ZoneOffset): string | null;
export function shopDayStartIso(day: string | null | undefined, runtime?: ZoneOffset): string | null;
export function shopDayEndIso(day: string | null | undefined, runtime?: ZoneOffset): string | null;
export function shopNextDayStartIso(day: string | null | undefined, runtime?: ZoneOffset): string | null;
export function shopCalendarToday(at?: Moment): Date;
export function formatShopTime(at: Moment, options: Intl.DateTimeFormatOptions, locale?: string): string;
export function shopWhen(at: Moment): string;
export function shopClockTime(at: Moment): string;
export function plainDay(value: string | null | undefined): string | null;
export function dayWords(day: string, options: Intl.DateTimeFormatOptions, locale?: string): string;
export function dateWords(value: string | null | undefined, options: Intl.DateTimeFormatOptions, locale?: string): string | null;
