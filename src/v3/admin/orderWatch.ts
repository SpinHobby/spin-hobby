import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { inUse } from "./inUse";

/*
 * Keeping up with orders while the admin is open (a busy week): how many were paid since staff last looked at the Orders list (the
 * "new" badge on its tab), and an address that opens one order (/admin#Orders/1234, the staff order email's button).
 */

/** How often the Orders list and the badge look for news: about once a minute, only in the admin window being used (inUse.ts). */
export const ORDERS_REFRESH_MS = 60_000;

/** localStorage: the server's clock when staff last saw the Orders list (shared by every admin tab on this computer). */
const SEEN_KEY = "ad:orders-seen";
const SEEN_EVENT = "ad:orders-seen";

/** The Orders list has been seen up to `asOf` (the server's clock with that answer): the badge starts again from there. */
export function markOrdersSeen(asOf: string) {
  const before = localStorage.getItem(SEEN_KEY);
  if (before && Date.parse(before) >= Date.parse(asOf)) return;
  localStorage.setItem(SEEN_KEY, asOf);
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
      try {
        const res = await api<{ count: number; asOf: string }>(
          `/admin/orders/new-paid${since ? `?since=${encodeURIComponent(since)}` : ""}`,
        );
        if (!active) return;
        if (!since) markOrdersSeen(res.asOf); // the first visit on this computer: nothing is "new" yet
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

/** sessionStorage: the order an /admin#Orders/1234 address asked for, kept through a sign-in that leaves the page (Google, Discord). */
const LINK_KEY = "ad:order-link";
const LINK = /^Orders\/(\d{1,9})$/;

/** The order the address asks for (/admin#Orders/1234), or the one it asked for before signing in; null for none. */
export function linkedOrderId(): number | null {
  const match = LINK.exec(decodeURIComponent(window.location.hash.slice(1)));
  if (match) {
    sessionStorage.setItem(LINK_KEY, match[1]);
    return Number(match[1]);
  }
  const kept = sessionStorage.getItem(LINK_KEY);
  return kept && /^\d{1,9}$/.test(kept) ? Number(kept) : null;
}

/** The linked order, once: the Orders screen opens it, and it is forgotten. */
export function takeLinkedOrder(): number | null {
  const id = linkedOrderId();
  sessionStorage.removeItem(LINK_KEY);
  return id;
}

/** Puts the open order in the address bar (#Orders/1234), or just #Orders, so the address can be copied and shared with staff. */
export function showOrderInAddress(id: number | null) {
  window.history.replaceState(null, "", id ? `#Orders/${id}` : "#Orders");
}
