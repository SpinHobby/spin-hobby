/** Types for fontLoading.js (see the notes there). */
export const FIRST_SCREEN: [family: string, weight: string][];
export const OWN_WORDS: { family: string; weight: string; text: string };
export function isLatin(face: { unicodeRange: string }): boolean;
export function askForFonts(home: boolean, fonts?: FontFaceSet): void;
export function afterFirstPaint(then: () => void, Observer?: typeof PerformanceObserver): void;
