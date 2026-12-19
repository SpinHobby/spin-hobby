/** Types for keepPlace.js (see the rules there). */
export function anchorIndex(bottoms: readonly number[]): number;
export function keepShift(before: number, after: number): number;
export function landingY(target: number, maxScroll: number): { y: number; reachable: boolean };
