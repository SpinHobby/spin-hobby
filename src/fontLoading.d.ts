/** Types for fontLoading.js (see the notes there). */
export const OWN_WORDS: { family: string; weight: string; text: string };
export const FONT_RULES: string[];
export function turnOnFonts(home: boolean, doc?: Document): void;
export function startFonts(path: string, doc?: Document, Observer?: typeof PerformanceObserver): void;
export function afterFirstPaint(then: () => void, Observer?: typeof PerformanceObserver): void;
