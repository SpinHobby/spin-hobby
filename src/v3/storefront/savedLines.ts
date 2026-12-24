import type { CartLine } from "./data";

/*
 * The cart and the "Buy now" item as saved in this browser: one copy, read by every part of the page that shows it and followed across
 * tabs, so a checkout left open in one tab doesn't go on offering what another tab has paid for. Each change is made to what is saved
 * at that moment, never to what a page drew earlier, and is written once by the tab that makes it (the others only read it).
 */

const NONE: CartLine[] = [];
/** The orders whose units left the cart lately, for the other tabs. */
const TAKEN_KEY = "spinhobby-cart-taken";
const TAKEN_KEPT = 20;
/** What this page keeps when the browser's storage is blocked or full. */
const memory = new Map<string, string>();
/** The lines last read under each key with the text they came from: the same text gives the same list. */
const lastRead = new Map<string, { raw: string | null; lines: CartLine[] }>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

function readRaw(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Saved text that isn't a list, or lines that aren't an item with a quantity, count as not there. */
function parse(raw: string | null): CartLine[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(saved)) return NONE;
    return (saved as (CartLine | null)[]).filter((l): l is CartLine => typeof l?.variationId === "string" && l.quantity > 0);
  } catch {
    return NONE;
  }
}

/** The lines saved under this key now (the same array until they change). */
export function savedLines(key: string): CartLine[] {
  const raw = readRaw(key);
  const last = lastRead.get(key);
  if (last && last.raw === raw) return last.lines;
  const lines = parse(raw);
  lastRead.set(key, { raw, lines });
  return lines;
}

/** Changes the lines saved under this key, for every part of this page and every other tab. */
export function changeLines(key: string, change: (current: CartLine[]) => CartLine[]) {
  const raw = JSON.stringify(change(savedLines(key)));
  try {
    localStorage.setItem(key, raw);
    memory.delete(key);
  } catch {
    memory.set(key, raw);
  }
  tell();
}

/** What this order bought is out of the saved lines already, whichever tab took it: every tab of an account may hear it was paid. */
export function takenOut(orderId: number): boolean {
  return takenOrders().includes(orderId);
}
export function noteTakenOut(orderId: number) {
  try {
    localStorage.setItem(TAKEN_KEY, JSON.stringify([...takenOrders().filter((id) => id !== orderId), orderId].slice(-TAKEN_KEPT)));
  } catch {
    /* storage blocked or full: the tabs then share no cart either */
  }
}
function takenOrders(): unknown[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(TAKEN_KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function changedElsewhere(e: StorageEvent) {
  if (e.key === null) memory.clear();
  else memory.delete(e.key); // the latest change wins
  tell();
}

/** Calls `listener` when saved lines may have changed, here or in another tab. Returns how to stop. */
export function onLinesChange(listener: () => void) {
  if (!listeners.size) {
    window.addEventListener("storage", changedElsewhere);
    // a page brought back whole by the Back button heard nothing while it was away
    window.addEventListener("pageshow", tell);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.removeEventListener("storage", changedElsewhere);
    window.removeEventListener("pageshow", tell);
  };
}
