import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { hashTarget } from "../storefront/keepPlace.js";
import { inUse } from "./inUse";

/*
 * Keeping up with orders while the admin is open (a busy week): how many were paid since staff last looked at the Orders list (the
 * "new" badge on its tab), and an address that opens one order (/admin#Orders/1234, the staff order email's button).
 */

/** How often the Orders list and the badge look for news: about once a minute, only in the admin window being used (inUse.ts). */
export const ORDERS_REFRESH_MS = 60_000;

/** localStorage: the server's clock when staff last saw the Orders list (shared by every admin tab on this computer). */
const SEEN_KEY = "ad:orders-seen";
/** localStorage: the orders paid just before that moment, which that list already showed (the server's `recentPaid`). */
const SEEN_IDS_KEY = "ad:orders-seen-ids";
const SEEN_EVENT = "ad:orders-seen";

/**
 * The Orders list has been seen up to `asOf` (the server's clock with that answer), including the `recentPaid` orders: the badge
 * starts again from there. (The server looks a little before `asOf`, for a payment that committed just after the read, and leaves
 * out the orders seen.)
 */
export function markOrdersSeen(asOf: string, recentPaid: number[] = []) {
  const before = localStorage.getItem(SEEN_KEY);
  if (before && Date.parse(before) >= Date.parse(asOf)) return;
  localStorage.setItem(SEEN_KEY, asOf);
  localStorage.setItem(SEEN_IDS_KEY, recentPaid.slice(0, 100).join(","));
  window.dispatchEvent(new Event(SEEN_EVENT));
}

/**
 * How many orders were paid since the Orders list was last seen; 0 while it is open (`viewing`). It asks the server once a minute,
 * and only while this admin window is in use, so tabs left in the background cost nothing.
 */
export function useNewPaidOrders(enabled: boolean, viewing: boolean): number {
  const [count, setCount] = useState(0);
  const viewingRef = useRef(viewing);
  useEffect(() => {
    viewingRef.current = viewing;
  }, [viewing]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let first = true;
    const check = async () => {
      // the list itself keeps the "seen" moment while it is open; a hidden window asks nothing (except once, to start the clock)
      if (viewingRef.current || (!first && !inUse())) return;
      first = false;
      const since = localStorage.getItem(SEEN_KEY);
      const seen = localStorage.getItem(SEEN_IDS_KEY);
      const params = new URLSearchParams();
      if (since) params.set("since", since);
      if (since && seen && /^\d+(,\d+)*$/.test(seen)) params.set("seen", seen);
      try {
        const res = await api<{ count: number; asOf: string; recentPaid?: number[] }>(`/admin/orders/new-paid?${params}`);
        if (!active) return;
        if (!since) markOrdersSeen(res.asOf, res.recentPaid); // the first visit on this computer: nothing is "new" yet
        setCount(since ? res.count : 0);
      } catch {
        // a missed minute is fine: the next one asks again
      }
    };
    void check();
    const timer = window.setInterval(check, ORDERS_REFRESH_MS);
    const seen = () => setCount(0);
    const otherTab = (e: StorageEvent) => e.key === SEEN_KEY && setCount(0);
    window.addEventListener(SEEN_EVENT, seen);
    window.addEventListener("storage", otherTab);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener(SEEN_EVENT, seen);
      window.removeEventListener("storage", otherTab);
    };
  }, [enabled]);

  return viewing ? 0 : count;
}

// ---------------------------------------------------------------- one order's address

/**
 * sessionStorage: the order an /admin#Orders/1234 address asked for and when, kept through a sign-in that leaves the page (Google,
 * Discord). It is forgotten after LINK_TTL_MS, so a link opened signed out and abandoned does not open that order on a later visit.
 */
const LINK_KEY = "ad:order-link";
const LINK_TTL_MS = 10 * 60_000;
const LINK = /^Orders\/(\d{1,9})$/;

/** The order the address asks for (/admin#Orders/1234), or the one it asked for shortly before signing in; null for none. */
export function linkedOrderId(): number | null {
  const match = LINK.exec(hashTarget(window.location.hash) ?? "");
  if (match) {
    sessionStorage.setItem(LINK_KEY, `${match[1]}@${Date.now()}`);
    return Number(match[1]);
  }
  const kept = /^(\d{1,9})@(\d+)$/.exec(sessionStorage.getItem(LINK_KEY) ?? "");
  if (kept && Date.now() - Number(kept[2]) < LINK_TTL_MS) return Number(kept[1]);
  sessionStorage.removeItem(LINK_KEY);
  return null;
}

/** The linked order, once: the Orders screen opens it, and it is forgotten. */
export function takeLinkedOrder(): number | null {
  const id = linkedOrderId();
  sessionStorage.removeItem(LINK_KEY);
  return id;
}

/** Calls `onLink` when an order's address is put in the address bar of an admin that is already open (pasted, or a link clicked). */
export function useOrderLinkChanges(onLink: () => void) {
  useEffect(() => {
    const changed = () => {
      if (LINK.test(hashTarget(window.location.hash) ?? "") && linkedOrderId() !== null) onLink();
    };
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, [onLink]);
}

/** Opens the linked order on an Orders screen that is already showing (OrdersScreen listens for this). */
export function openLinkedOrderNow() {
  const id = takeLinkedOrder();
  if (id !== null) window.dispatchEvent(new CustomEvent("ad:open-order", { detail: id }));
}

// ---------------------------------------------------------------- the sidebar's "to ship" number

const TO_SHIP_EVENT = "ad:to-ship-count";

/** The Orders list's own "To ship" count (fresher than the dashboard's, which loads once), for the sidebar badge. */
export function announceToShip(count: number) {
  window.dispatchEvent(new CustomEvent(TO_SHIP_EVENT, { detail: count }));
}

/** The sidebar's "to ship" number: the dashboard's, or the Orders list's when that is newer, so the two never disagree on screen. */
export function useToShipCount(fromDashboard: number): number {
  const [live, setLive] = useState<{ count: number; dashboard: number } | null>(null);
  const dashboardRef = useRef(fromDashboard);
  useEffect(() => {
    dashboardRef.current = fromDashboard;
  }, [fromDashboard]);
  useEffect(() => {
    const heard = (e: Event) => setLive({ count: (e as CustomEvent<number>).detail, dashboard: dashboardRef.current });
    window.addEventListener(TO_SHIP_EVENT, heard);
    return () => window.removeEventListener(TO_SHIP_EVENT, heard);
  }, []);
  // a dashboard reloaded since then is newer again
  return live && live.dashboard === fromDashboard ? live.count : fromDashboard;
}

/** Puts the open order in the address bar (#Orders/1234), or just #Orders, so the address can be copied and shared with staff. */
export function showOrderInAddress(id: number | null) {
  window.history.replaceState(null, "", id ? `#Orders/${id}` : "#Orders");
}
