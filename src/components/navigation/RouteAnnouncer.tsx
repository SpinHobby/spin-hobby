import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { announce, useAnnouncer } from "../hooks";
import { noteMovedInApp } from "./pageMoves";

/** Where the app has its own way of moving between screens (the admin's tabs, the UI kit), so this stays out of it. */
const OWN_NAVIGATION = /^\/(admin|ui-kit)(\/|$)/;
/** How long to wait for the new page to set its title and draw its heading (a lazy page, a product that is still loading). */
const WAIT_MS = 1500;
const STEP_MS = 100;

/**
 * A page change inside the app is otherwise silent for screen-reader users, and keyboard focus stays on the link that was pressed
 * (WCAG 2.4.3, 4.1.3). After each change of address this says the new page's title through the site's live region and puts focus at
 * the start of the new page: its h1, or its <main> when it has none. It leaves focus alone while someone is typing (a search box) or a
 * dialog is open. Render it once inside the router.
 */
export function RouteAnnouncer() {
  const { pathname } = useLocation();
  useAnnouncer();
  const loaded = useRef(pathname);
  // a layout effect, so the new page's own effects already know it (./pageMoves.ts)
  useLayoutEffect(() => {
    if (pathname !== loaded.current) noteMovedInApp(true);
  }, [pathname]);
  useLayoutEffect(() => () => noteMovedInApp(false), []);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false; // the first page is announced by the browser itself
      return;
    }
    if (OWN_NAVIGATION.test(pathname)) return;
    const before = document.title;
    const started = Date.now();
    let timer = 0;
    const settle = () => {
      const heading = visible(document.querySelector<HTMLElement>("main h1") ?? document.querySelector<HTMLElement>("h1"));
      // pages set their title and draw their heading in their own effects, some only once their data has come: wait a little for both
      if ((document.title === before || !heading) && Date.now() - started < WAIT_MS) {
        timer = window.setTimeout(settle, STEP_MS);
        return;
      }
      announce(document.title);
      const now = document.activeElement;
      const typing = !!now?.matches("input, textarea, select, [contenteditable='true']");
      const inDialog = !!document.querySelector('[aria-modal="true"]:not([inert])');
      if (typing || inDialog) return;
      const target = heading ?? visible(document.querySelector<HTMLElement>("main"));
      if (!target) return;
      if (!target.hasAttribute("tabindex")) {
        target.setAttribute("tabindex", "-1");
        target.setAttribute("data-focus-start", "");
      }
      target.focus({ preventScroll: true });
    };
    timer = window.setTimeout(settle, STEP_MS);
    return () => window.clearTimeout(timer);
  }, [pathname]);
  return null;
}

function visible(el: HTMLElement | null) {
  return el && el.getClientRects().length > 0 && !el.closest("[inert], [aria-hidden='true']") ? el : null;
}
