import { afterPurchase } from "../checkout/paymentSettled";
import type { CartLine } from "./data";

/*
 * The cart and the "Buy now" item as saved in this browser: one copy, read by every part of the page that shows it. Each change is made
 * to what is saved at that moment, never to what a page drew earlier, and is written once by the tab that makes it.
 *
 * The cart is one for all tabs. The "Buy now" item is the tab's own (sessionStorage: a reload, Back and Forward keep it), so a checkout
 * stays a checkout for the item it was opened for; the tabs share only which items "Buy now" orders took. Either way a checkout left
 * open in one tab doesn't go on offering what another tab has paid for.
 */

export const BUY_NOW_KEY = "spinhobby-buy-now-v1";
/** The orders already in BUY_NOW_TAKEN_KEY when this tab last wrote its item: they took none of the units it holds. */
const BUY_NOW_SEEN_KEY = "spinhobby-buy-now-seen";
/** What the latest "Buy now" orders took, for every tab. */
const BUY_NOW_TAKEN_KEY = "spinhobby-buy-now-taken";
const TAB_KEYS = [BUY_NOW_KEY, BUY_NOW_SEEN_KEY];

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
const storageOf = (key: string) => (TAB_KEYS.includes(key) ? sessionStorage : localStorage);

function readRaw(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return storageOf(key).getItem(key);
  } catch {
    return null;
  }
}
function writeRaw(key: string, raw: string) {
  try {
    storageOf(key).setItem(key, raw);
    memory.delete(key);
  } catch {
    memory.set(key, raw);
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

/**
 * An earlier version kept the "Buy now" item for all tabs: a tab with none of its own takes that one over, once, so a checkout open while
 * the site was updated keeps its item. An emptied list ("[]") is the tab's own: what the shopper removed never comes back. Only for the
 * "Buy now" checkout: a tab on the cart's would take the item from a tab still open on that earlier version.
 */
export function adoptSharedBuyNow() {
  if (readRaw(BUY_NOW_KEY) !== null) return;
  try {
    const kept = localStorage.getItem(BUY_NOW_KEY);
    if (kept === null) return;
    writeRaw(BUY_NOW_KEY, kept);
    // held only in this page's memory, a reload would still need the old copy
    if (!memory.has(BUY_NOW_KEY)) localStorage.removeItem(BUY_NOW_KEY);
  } catch {
    /* storage blocked: there is nothing to take over */
  }
}

/** The lines saved under this key now (the same array until they change). */
export function savedLines(key: string): CartLine[] {
  const buyNow = key === BUY_NOW_KEY;
  const raw = buyNow ? JSON.stringify([...TAB_KEYS, BUY_NOW_TAKEN_KEY].map(readRaw)) : readRaw(key);
  const last = lastRead.get(key);
  if (last && last.raw === raw) return last.lines;
  const lines = buyNow ? notTaken(parse(readRaw(key))) : parse(raw);
  lastRead.set(key, { raw, lines });
  return lines;
}

interface Taken {
  orderId: number;
  items: { variationId: string; quantity: number }[];
}
function readList(key: string): unknown[] {
  try {
    const saved: unknown = JSON.parse(readRaw(key) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}
const isTaken = (t: Partial<Taken> | null) =>
  typeof t?.orderId === "number" && Array.isArray(t.items) && t.items.every((i) => typeof i?.variationId === "string");
const buyNowTaken = () => (readList(BUY_NOW_TAKEN_KEY) as Taken[]).filter(isTaken);

/** This tab's "Buy now" lines without what orders took since it wrote them, whichever tab ordered. */
function notTaken(lines: CartLine[]): CartLine[] {
  const seen = readList(BUY_NOW_SEEN_KEY);
  const items = buyNowTaken().flatMap((t) => (seen.includes(t.orderId) ? [] : t.items));
  return afterPurchase(lines, items).filter((l) => l.quantity > 0);
}

/** A "Buy now" order was paid: its units leave the item of every tab that holds them, once however often this is heard. */
export function noteBuyNowTaken(orderId: number, items: Taken["items"]) {
  const taken = buyNowTaken();
  if (taken.some((t) => t.orderId === orderId)) return;
  writeRaw(BUY_NOW_TAKEN_KEY, JSON.stringify([...taken, { orderId, items }].slice(-TAKEN_KEPT)));
  tell();
}

/** This tab's "Buy now" item is gone because an order took it, not because the shopper removed it here. */
export const buyNowOrdered = () => !savedLines(BUY_NOW_KEY).length && parse(readRaw(BUY_NOW_KEY)).length > 0;

/** Changes the lines saved under this key, for every part of this page (and every other tab, for the cart). */
export function changeLines(key: string, change: (current: CartLine[]) => CartLine[]) {
  writeRaw(key, JSON.stringify(change(savedLines(key))));
  if (key === BUY_NOW_KEY) writeRaw(BUY_NOW_SEEN_KEY, JSON.stringify(buyNowTaken().map((t) => t.orderId)));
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
