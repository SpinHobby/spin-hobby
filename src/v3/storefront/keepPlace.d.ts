/** Types for keepPlace.js (see the rules there). */
export function anchorIndex(bottoms: readonly number[]): number;
export function keptPlace(boxes: readonly { top: number; bottom: number }[], columnBottom: number): { index: number; before: number };
export function placeOf(index: number, boxTop: number, columnBottom: number): number;
export function keepShift(before: number, after: number): number;
export function landingY(target: number, maxScroll: number): { y: number; reachable: boolean };
export function hashTarget(hash: string): string | null;
