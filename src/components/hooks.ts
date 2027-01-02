import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { isOn } from "../features";

/**
 * A toast with a button ("View cart"). A plain string is still accepted everywhere and means text only. `ms`: how long it stays, for a
 * text too long to read in the usual time.
 */
export type ToastInput = string | { text: string; actionLabel?: string; onAction?: () => void; progress?: number; ms?: number };

/** How long a toast with a button stays: long enough to read it and reach the button. */
const ACTION_TOAST_MS = 5000;

/**
 * A short message shown for a moment (pass `toast` to PanelLayout, call `flash("Saved")`). `flash` also takes
 * `{ text, actionLabel, onAction }`; `action` then holds the button, and `hold` / `release` pause the timer while the toast is
 * hovered or has keyboard focus, so nobody loses the button just as they reach it.
 */
export function useToast(duration = 2200) {
  const [state, setState] = useState<{ text: string; actionLabel?: string; onAction?: () => void; progress?: number }>({ text: "" });
  const timer = useRef<number | undefined>(undefined);
  const lastMs = useRef(duration);
  const held = useRef(false);
  const shown = useRef(false);
  const start = useCallback((ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      shown.current = false;
      setState({ text: "" });
    }, ms);
  }, []);
  const flash = useCallback(
    (message: ToastInput) => {
      const t = typeof message === "string" ? { text: message } : message;
      const ms = t.ms ?? (t.actionLabel && t.onAction ? Math.max(duration, ACTION_TOAST_MS) : duration);
      lastMs.current = ms;
      // a toast that was not on screen cannot still be hovered (its mouse-leave never came)
      if (!shown.current) held.current = false;
      shown.current = true;
      setState(t);
      // a new message under the pointer waits for it to leave, so the toast does not vanish from under it
      if (!held.current) start(ms);
    },
    [duration, start],
  );
  const hold = useCallback(() => {
    held.current = true;
    window.clearTimeout(timer.current);
  }, []);
  const release = useCallback(() => {
    held.current = false;
    start(lastMs.current);
  }, [start]);
  const dismiss = useCallback(() => {
    held.current = false;
    shown.current = false;
    window.clearTimeout(timer.current);
    setState({ text: "" });
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const action = state.actionLabel && state.onAction ? { label: state.actionLabel, run: state.onAction } : null;
  return { toast: state.text, progress: state.progress, action, flash, hold, release, dismiss };
}

/** Calls `onEscape` when Escape is pressed (null: not listening). Drawers and dialogs close with it. */
export function useEscape(onEscape: (() => void) | null) {
  useEffect(() => {
    if (!onEscape) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEscape();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onEscape]);
}

// ---- modal layers: drawers, dialogs and sheets that hold the keyboard while they are open

const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** What Tab can reach inside `root`, in order: enabled, shown, and not in an inert part. */
export function focusablesIn(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0 && !el.closest("[inert]") && getComputedStyle(el).visibility !== "hidden",
  );
}

type ModalLayer = { panel: HTMLElement; keep: (HTMLElement | null)[]; inerted: HTMLElement[]; onClose: () => void };
/** The modal layers open now, newest last. Only the newest one holds Tab, answers Escape and has the page behind it made inert. */
const modalStack: ModalLayer[] = [];
/** The panels of the layers open now, modal or not. */
const openPanels = new Set<HTMLElement>();

/**
 * Makes everything outside the layer inert (no clicks, no Tab, hidden from screen readers): every sibling of the panel and of each of
 * its ancestors up to <body>, except the layer's own pieces (its backdrop) and the live region that announces things.
 */
function inertOutside(layer: ModalLayer) {
  let node: HTMLElement = layer.panel;
  while (node.parentElement && node !== document.body) {
    for (const sibling of Array.from(node.parentElement.children)) {
      if (
        sibling === node ||
        !(sibling instanceof HTMLElement) ||
        layer.keep.includes(sibling) ||
        sibling.hasAttribute("inert") ||
        sibling.hasAttribute("data-announcer") ||
        ["SCRIPT", "STYLE", "LINK"].includes(sibling.tagName)
      )
        continue;
      sibling.setAttribute("inert", "");
      layer.inerted.push(sibling);
    }
    node = node.parentElement;
  }
}
function releaseOutside(layer: ModalLayer) {
  // a layer that is playing its exit sets its own inert (React owns that one), so it is left alone
  for (const el of layer.inerted) if (el.getAttribute("data-state") !== "closing") el.removeAttribute("inert");
  layer.inerted = [];
}

function onModalKey(e: KeyboardEvent) {
  const top = modalStack[modalStack.length - 1];
  if (!top) return;
  if (e.key === "Escape") {
    e.preventDefault();
    top.onClose();
    return;
  }
  if (e.key !== "Tab") return;
  const items = focusablesIn(top.panel);
  const now = document.activeElement;
  if (items.length === 0) {
    e.preventDefault();
    top.panel.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const inside = now instanceof Node && top.panel.contains(now);
  if (e.shiftKey && (!inside || now === first || now === top.panel)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (!inside || now === last)) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Makes `ref` a proper modal while `open` (WCAG 2.1.2, 2.4.3): focus moves into it (to an element marked `data-autofocus`, else the
 * panel itself, which then needs no tabIndex of its own), Tab and Shift+Tab cycle inside it, Escape calls `onClose`, the rest of the page
 * is inert and hidden from screen readers, and when it closes focus goes back to whatever opened it (or to `fallback()` if that is gone or hidden).
 * `keep` lists the layer's own pieces that sit beside the panel and must stay live (its backdrop, so a click on it still closes).
 *
 * `modal: false` is for a popover that is not a modal (the account panel): focus in, Escape and focus back, but no trap and no inert page.
 * Pass `open: false` while a layer only plays its exit picture. Drawer and Dialog already use it; use it for any new overlay.
 */
export function useModalFocus(
  ref: { current: HTMLElement | null },
  {
    open = true,
    onClose,
    modal = true,
    keep = [],
    fallback,
  }: {
    open?: boolean;
    onClose?: (() => void) | null;
    modal?: boolean;
    keep?: { current: HTMLElement | null }[];
    fallback?: () => HTMLElement | null;
  } = {},
) {
  const latest = useRef({ onClose, keep, fallback });
  latest.current = { onClose, keep, fallback };
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const opener =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    const close = () => latest.current.onClose?.();
    if (!panel.contains(document.activeElement)) {
      const target = panel.querySelector<HTMLElement>("[data-autofocus]") ?? panel;
      if (target === panel && !panel.hasAttribute("tabindex")) {
        panel.setAttribute("tabindex", "-1");
        panel.setAttribute("data-focus-start", ""); // focused only as a starting point: no ring round the whole panel
      }
      target.focus({ preventScroll: true });
    }
    openPanels.add(panel);
    let layer: ModalLayer | null = null;
    let escape: ((e: KeyboardEvent) => void) | null = null;
    if (modal) {
      layer = { panel, keep: latest.current.keep.map((k) => k.current), inerted: [], onClose: close };
      const below = modalStack[modalStack.length - 1];
      if (below) releaseOutside(below);
      else document.addEventListener("keydown", onModalKey);
      modalStack.push(layer);
      inertOutside(layer);
    } else {
      escape = (e: KeyboardEvent) => {
        if (e.key === "Escape" && !modalStack.some((l) => !l.panel.contains(panel))) close();
      };
      document.addEventListener("keydown", escape);
    }
    return () => {
      if (escape) document.removeEventListener("keydown", escape);
      if (layer) {
        const at = modalStack.indexOf(layer);
        const wasTop = at === modalStack.length - 1;
        if (at >= 0) modalStack.splice(at, 1);
        releaseOutside(layer);
        const top = modalStack[modalStack.length - 1];
        if (wasTop && top) inertOutside(top);
        if (!top) document.removeEventListener("keydown", onModalKey);
      }
      openPanels.delete(panel);
      // back to the opener, unless the person has already put focus somewhere else that is still live. After the commit: React puts
      // back the focus it saw before a commit, which would undo a move made here, in the middle of it
      queueMicrotask(() => {
        if (openPanels.has(panel)) return; // opened again straight away (React's development double run)
        const now = document.activeElement;
        const lost = !now || now === document.body || panel.contains(now) || !!now.closest('[inert], [data-state="closing"]');
        if (!lost) return;
        if (opener?.isConnected && !opener.closest("[inert]")) opener.focus({ preventScroll: true });
        // the opener is gone, or it is no longer shown and so did not take focus
        if (document.activeElement !== opener) latest.current.fallback?.()?.focus({ preventScroll: true });
      });
    };
  }, [open, modal, ref]);
}

/**
 * For a sheet that is a plain column of the page on wider screens (the shop's filters, a panel's menu): closes it when the window grows
 * past the size where it is a sheet, or the page would stay inert behind a sheet that is no longer there. The stylesheet decides what a
 * sheet is (`position: fixed`), so it is asked rather than a second copy of its breakpoint.
 */
export function useCloseWhenDocked(ref: { current: HTMLElement | null }, open: boolean, onClose: () => void) {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    if (!open) return;
    const check = () => {
      if (ref.current && getComputedStyle(ref.current).position !== "fixed") latest.current();
    };
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [open, ref]);
}

// ---- one polite live region for the whole site

let liveEl: HTMLElement | null = null;
let liveTimer: number | undefined;

/**
 * The site's one polite status region, made once and kept in <body> outside the app (so a modal never makes it inert). Screen readers
 * only read a region that already existed before its text changed, so it is created early (by useAnnouncer) and only its text changes.
 */
function liveRegion() {
  if (liveEl?.isConnected) return liveEl;
  liveEl = document.createElement("div");
  liveEl.setAttribute("role", "status");
  liveEl.setAttribute("aria-live", "polite");
  liveEl.setAttribute("aria-atomic", "true");
  liveEl.setAttribute("data-announcer", "");
  Object.assign(liveEl.style, {
    position: "absolute",
    width: "1px",
    height: "1px",
    margin: "-1px",
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  });
  document.body.appendChild(liveEl);
  return liveEl;
}

/** Says `text` once to screen-reader users, politely (after what they are hearing now). The same text twice is said twice. */
export function announce(text: string) {
  const el = liveRegion();
  window.clearTimeout(liveTimer);
  el.textContent = "";
  // emptied first and filled a moment later, so a repeat of the last message still counts as a change
  liveTimer = window.setTimeout(() => {
    el.textContent = text;
  }, 150);
}

/** Puts the live region in the page now, ahead of the first message, and returns `announce`. */
export function useAnnouncer() {
  useEffect(() => {
    liveRegion();
  }, []);
  return announce;
}

const THEME_KEY = "spinhobby-theme"; // same key the existing app + index.html use

export type Theme = "light" | "dark";

function readTheme(): Theme {
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "light" || attr === "dark") return attr;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Light or dark, remembered on this device (the ☀/☾ button). */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage blocked */
    }
  }, [theme]);
  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  return { theme, toggle };
}

/** True when the person asked their device for less motion: skip decorative animation then. */
export function prefersReducedMotion() {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Lets something that was just closed finish leaving the screen. `open` is the real state: it decides everything at once (focus, Escape,
 * what a screen reader hears). Only the picture lingers: when `open` turns false the node stays `ms` more milliseconds (at most 250) with
 * `closing` true, so the caller puts `data-state="closing"`, `inert` and no pointer events on it, and CSS plays the exit. Gone on its own
 * after that, whatever the animation does. With the flag "livelyMotion" off, or for "reduce motion", there is no delay at all: `mounted`
 * is exactly `open`.
 */
export function usePresence(open: boolean, ms = 200) {
  const animate = isOn("livelyMotion") && !prefersReducedMotion();
  const [lingering, setLingering] = useState(false);
  if (open && lingering) setLingering(false);
  const closing = !open && animate && lingering;
  // the exit starts in the same render that `open` turns false (no frame of the open picture in between)
  const wasOpen = useRef(open);
  const startsClosing = !open && animate && wasOpen.current && !lingering;
  useLayoutEffect(() => {
    wasOpen.current = open;
    if (startsClosing) setLingering(true);
  }, [open, startsClosing]);
  useEffect(() => {
    if (!closing) return;
    const t = window.setTimeout(() => setLingering(false), Math.min(ms, 250));
    return () => window.clearTimeout(t);
  }, [closing, ms]);
  return { mounted: open || closing || startsClosing, closing: closing || startsClosing };
}

/** The latest value that was not empty: what a layer keeps showing while it plays its exit after the real value has gone. */
export function useHeld<T>(value: T | null | undefined | false): T | null {
  const held = useRef<T | null>(null);
  if (value) held.current = value;
  return value || held.current;
}

/**
 * Puts keyboard focus back where it was when a layer (drawer, dialog, sheet) closes: the moment `open` turns false, not when its exit
 * picture ends. Only with the flag "livelyMotion" on. Does nothing when the shopper has since moved focus somewhere real.
 */
export function useReturnFocus(open: boolean) {
  const opener = useRef<HTMLElement | null>(null);
  const was = useRef(open);
  if (open && !was.current && typeof document !== "undefined") {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  useLayoutEffect(() => {
    if (was.current && !open && isOn("livelyMotion")) {
      const el = opener.current;
      const now = document.activeElement;
      const lost = !now || now === document.body || !!now.closest('[inert], [data-state="closing"]');
      if (lost && el?.isConnected) el.focus({ preventScroll: true });
    }
    was.current = open;
  }, [open]);
}

/**
 * Swapping a list for a new one (another tab's products) as "old fades out, new rises in" instead of the old list sitting there until
 * the new one pops in. `key` names what is being shown (the address); `content` is the data on screen (the items array). When `key`
 * changes, `phase` is "leaving" until `content` is replaced (put `ui-leaving` on the list then), and "slow" if that takes a while
 * (show a loading placeholder instead). `round` goes up each time new content arrives: use it as the list's `key` so every item
 * plays its entrance again (with `ui-stagger` on the list, one after another).
 */
export function useContentSwap(key: unknown, content: unknown, { slowAfter = 400, giveUpAfter = 5000 } = {}) {
  const [phase, setPhase] = useState<"shown" | "leaving" | "slow">("shown");
  const [round, setRound] = useState(0);
  const shownKey = useRef(key);
  const stale = useRef<unknown>(undefined);
  const before = useRef(content); // the content of the previous render
  const settled = useRef({ key, content }); // the last key and content that were fully shown together
  useLayoutEffect(() => {
    const previous = before.current;
    before.current = content;
    if (shownKey.current === key) {
      if (phase === "shown") settled.current = { key, content };
      return;
    }
    shownKey.current = key;
    // The new content is here already (a list kept from an earlier visit arrives in the same render as its key, and
    // going back to the list that was just on screen brings the very same one): nothing to wait for.
    const back = settled.current.key === key && settled.current.content === content;
    if (content !== previous || back) {
      settled.current = { key, content };
      setPhase("shown");
      if (!back || phase !== "shown") setRound((r) => r + 1);
      return;
    }
    stale.current = content;
    setPhase("leaving");
  }, [content, key, phase]);
  useLayoutEffect(() => {
    if (phase === "shown" || content === stale.current) return;
    setPhase("shown");
    setRound((r) => r + 1);
  }, [content, phase]);
  const waiting = phase !== "shown";
  useEffect(() => {
    if (!waiting) return;
    const slow = window.setTimeout(() => setPhase((p) => (p === "leaving" ? "slow" : p)), slowAfter);
    const giveUp = window.setTimeout(() => setPhase("shown"), giveUpAfter); // nothing new came (an error, or the same data)
    return () => {
      window.clearTimeout(slow);
      window.clearTimeout(giveUp);
    };
  }, [waiting, slowAfter, giveUpAfter]);
  return { phase, round };
}

/**
 * A scrolling box without a scrollbar: its top and bottom edges fade out while there is more to scroll that way, which says "more
 * here" more quietly than a bar. Put the returned ref on the box and the `ui-scroll-fade` class on it (styles/motion.scss).
 */
export function useScrollFade<T extends HTMLElement>() {
  const cleanup = useRef<(() => void) | null>(null);
  return useCallback((el: T | null) => {
    cleanup.current?.();
    cleanup.current = null;
    if (!el) return;
    const update = () => {
      el.toggleAttribute("data-fade-top", el.scrollTop > 2);
      el.toggleAttribute("data-fade-bottom", el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    };
    el.addEventListener("scroll", update, { passive: true });
    // the box or what's inside it changes size (a window resize, a section opening). The observer also reports each box once as
    // soon as it has been laid out, before it is painted: that is the first update. Reading the sizes here instead would make the
    // browser lay out the whole page in the middle of drawing it, which cost phones about half a second on the home page.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    if (ro) {
      ro.observe(el);
      for (const child of Array.from(el.children)) ro.observe(child);
    } else {
      requestAnimationFrame(update);
    }
    cleanup.current = () => {
      el.removeEventListener("scroll", update);
      ro?.disconnect();
    };
  }, []);
}

/* ---------- Moving between pages with a shared picture (View Transitions) ----------
 * Where the browser can (Chrome, Edge, Safari 18+), a change of page is drawn as one motion: the old page fades into the new one,
 * and an element that carries the same `view-transition-name` on both sides (a product's photo on its card and on its page) moves
 * and grows from one place to the other. Elsewhere, and for people who ask for less motion, the change just happens. */

let pageTransition = false;
/** True while a page transition is being drawn: the page's own entrance animation stands down so the two don't fight. */
export const inPageTransition = () => pageTransition;

/** True when the modern motion layer (flag "livelyMotion") may run its scripted effects: the flag is on and nobody asked for less motion. */
export const livelyOn = () => isOn("livelyMotion") && !prefersReducedMotion();

let restoring = false;
/** True while Back is putting a list back as it was (flag "livelyMotion"): the page's own entrance stands down to a short fade. */
/** True when the product page's main photo has loaded (or there is none to wait for), so the shared-photo move lands on a picture. */
export const mainPhotoReady = () => {
  const m = document.querySelector<HTMLImageElement>(".sf-pp__main img");
  return !m || m.complete;
};
export const isRestoring = () => restoring;
export const setRestoring = (on: boolean) => {
  restoring = on;
};

let opening = false;
/** True while a product page is being opened by runPhotoTransition, so a second layer of code does not start a second one. */
export const isOpeningPage = () => opening;

type TransitionDocument = Document & {
  startViewTransition?: (update: () => Promise<void> | void) => { finished: Promise<void> };
};

/**
 * Runs `update` (a navigation) as a page transition. `shown` says when the new page is on screen (the router applies a navigation a
 * moment later); the wait gives up after `limit` ms so a slow page never freezes the old one. Returns once the motion has finished.
 */
export function runPageTransition(update: () => void, shown: () => boolean, limit = 400): Promise<void> {
  const doc = document as TransitionDocument;
  if (!doc.startViewTransition || prefersReducedMotion()) {
    update();
    return Promise.resolve();
  }
  pageTransition = true;
  let transition: { finished: Promise<void>; ready?: Promise<void>; updateCallbackDone?: Promise<void> };
  try {
    transition = doc.startViewTransition(
      () =>
        new Promise<void>((resolve) => {
          update();
          const started = performance.now();
          // a timer, not animation frames: the browser draws no frames while it waits for this update
          const check = () => (shown() || performance.now() - started > limit ? resolve() : window.setTimeout(check, 16));
          window.setTimeout(check, 0);
        }),
    ) as typeof transition;
  } catch (e) {
    pageTransition = false;
    throw e;
  }
  // a transition the browser skips (the tab went to the background, another one started) still changes the page: not an error
  transition.ready?.catch(() => undefined);
  transition.updateCallbackDone?.catch(() => undefined);
  const done = () => {
    pageTransition = false;
  };
  return transition.finished.then(done, done);
}

/**
 * Opens a product page with its photo travelling from where it was tapped (flag "livelyMotion"; the caller checks livelyOn()).
 * `source` is the photo that was tapped: it carries the shared name only while the transition starts, and the name is taken off
 * again as soon as the old picture is taken, when the update runs, whatever happens after. A photo that is off screen is not named
 * (the page still cross-fades). Not named either from a product page, whose own main photo already has the name.
 */
export function runPhotoTransition(update: () => void, shown: () => boolean, source: HTMLElement | null, limit = 400): Promise<void> {
  const box = source?.getBoundingClientRect();
  const visible =
    !!box && box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
  const named = visible && !document.querySelector(".sf-pp__main") ? source : null;
  const clear = () => named?.style.removeProperty("view-transition-name");
  let called = false;
  const run = () => {
    clear();
    called = true;
    opening = true;
    try {
      update();
    } finally {
      opening = false;
    }
  };
  named?.style.setProperty("view-transition-name", "sf-photo");
  try {
    return runPageTransition(run, shown, limit).finally(clear);
  } catch {
    clear();
    if (!called) run();
    return Promise.resolve();
  }
}

/**
 * A photo that is still on its way fades in when it arrives instead of popping (flag "livelyMotion"). Put `ref` on the box that holds
 * the <img> as its direct child. While the photo is loading, and only if it would be seen soon (eager, or lazy and near the screen),
 * the box carries `data-wait` (the stylesheet hides the picture then); it is taken off after the photo's load and one more frame (so
 * the frame and crop were applied first), on an error, and after 2.5 s whatever happens. Never for a photo that is already there.
 * `key` names the photo: a different one starts again.
 */
export function useImageWait<T extends HTMLElement>(ref: { current: T | null }, key: unknown, { main = false } = {}) {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !livelyOn()) return;
    // the product page's own photo during a photo transition: the card's photo is flying onto it, so it must not be hidden
    if (main && (inPageTransition() || isOpeningPage())) return;
    const img = box.querySelector<HTMLImageElement>(":scope > img:not(.sf-img__alt)");
    if (!img || img.complete) return;
    let frame = 0;
    let done = false;
    let failsafe = 0;
    function clear() {
      if (done) return;
      done = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(failsafe);
      img!.removeEventListener("load", onLoad);
      img!.removeEventListener("error", clear);
      box!.removeAttribute("data-wait");
    }
    function onLoad() {
      frame = requestAnimationFrame(clear);
    }
    const arm = () => {
      if (done) return;
      failsafe = window.setTimeout(clear, 2500);
      box.setAttribute("data-wait", "");
      img.addEventListener("load", onLoad);
      img.addEventListener("error", clear);
    };
    if (img.loading === "lazy") {
      // positions are all read first and the attributes written after (one batch per commit), still before the first paint
      pending.push({ img, arm, cancelled: () => done });
      if (pending.length === 1) queueMicrotask(flushPending);
    } else arm();
    return clear;
  }, [ref, key, main]);
}

const pending: { img: HTMLImageElement; arm: () => void; cancelled: () => boolean }[] = [];
function flushPending() {
  const batch = pending.splice(0);
  const near = batch.map(({ img, cancelled }) => {
    if (cancelled()) return false;
    const r = img.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > -200 && r.top < innerHeight + 300 && r.right > -200 && r.left < innerWidth + 200;
  });
  batch.forEach((b, n) => {
    if (near[n] && !b.img.complete) b.arm();
  });
}

/**
 * A short fade-and-rise on the element each time `key` changes (a new page or section), so the change reads as moving somewhere
 * rather than a flash. Put the returned `ref` on the content that changes, not on what stays put (the header, a sidebar). The first
 * showing doesn't animate. `rise` is how far it travels up, in pixels.
 */
export function useEnterAnimation<T extends HTMLElement>(key: unknown, rise = 10) {
  const ref = useRef<T>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = ref.current;
    if (!el?.animate || prefersReducedMotion() || inPageTransition()) return;
    if (isRestoring()) {
      // Back to a list already seen: nothing rises again, the page only fades in for a moment
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
      return;
    }
    el.animate(
      [
        { opacity: 0, transform: `translateY(${rise}px)` },
        { opacity: 1, transform: "none" },
      ],
      {
        duration: 320,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
    );
  }, [key, rise]);
  return ref;
}

/**
 * A highlight that glides to the chosen item of a list (the side panel's tabs, Tabs, SegmentedControl). Put `ref` on the list, mark
 * the chosen item with `data-on="true"`, and render `<span className="ui-ind ..." style={style} />` inside the list. `axis` is the
 * direction the list runs. The first placement doesn't animate (`ready` turns on after it), so nothing slides in from a corner.
 */
export function useSlidingIndicator<T extends HTMLElement>(active: unknown, axis: "x" | "y" = "x", scaled = false, enabled = true) {
  const ref = useRef<T>(null);
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0 });
  const [placed, setPlaced] = useState(false);
  const [ready, setReady] = useState(false);
  // Placed from a resize observer, which reports the list once it has been laid out (and again whenever it changes size), never
  // while the page is still being built: reading positions there made the browser lay out the whole page once per indicator on
  // every render, most of the home page's freeze on phones. The indicator therefore moves one frame after the choice changes.
  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    const place = () => {
      setPlaced(true);
      const on = list.querySelector<HTMLElement>('[data-on="true"]');
      if (!on) {
        setStyle({ opacity: 0 });
        return;
      }
      if (scaled) {
        // the indicator is 1px wide and stretched with a transform, so gliding never changes the layout; hidden while its box has no size
        if (!on.offsetWidth) setStyle({ opacity: 0 });
        else setStyle({ transform: `translateX(${on.offsetLeft}px) scaleX(${on.offsetWidth})`, opacity: 1 });
        return;
      }
      setStyle(
        axis === "y"
          ? { transform: `translateY(${on.offsetTop}px)`, height: on.offsetHeight, opacity: 1 }
          : { transform: `translateX(${on.offsetLeft}px)`, width: on.offsetWidth, opacity: 1 },
      );
    };
    if (typeof ResizeObserver === "undefined") {
      place();
      return;
    }
    const ro = new ResizeObserver(place);
    ro.observe(list);
    return () => ro.disconnect();
  }, [active, axis, scaled]);
  // gliding turns on a frame after the first placement has been drawn, so the indicator never flies in from the corner
  useEffect(() => {
    if (!enabled || !placed) return;
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, [enabled, placed]);
  return { ref, style, ready };
}

/**
 * Marks a wishlist heart that the shopper has just turned on (flag "livelyMotion"), so its pop plays for a press and never on page load.
 * `data-just-on` is taken off again when the animation ends, and after 900 ms whatever happens, so nothing is left marked. The empty
 * `.sf-heart-fx` element inside each heart is where the hand-drawn hearts (D2) are meant to go.
 */
export function markJustOn(el: HTMLElement | null, art?: HeartArt) {
  if (!el || !livelyOn()) return;
  el.removeAttribute("data-just-on");
  void el.offsetWidth; // a second press in a row plays it again
  el.setAttribute("data-just-on", "");
  const clear = () => {
    window.clearTimeout(timer);
    el.removeEventListener("animationend", onEnd);
    el.removeAttribute("data-just-on");
  };
  const onEnd = (e: AnimationEvent) => {
    if (e.target === el) clear();
  };
  const timer = window.setTimeout(clear, 900);
  el.addEventListener("animationend", onEnd);
  if (art) doodleHearts(el, art);
}

/**
 * Two hand-drawn hearts leave a wishlist heart that was just turned on (flag "livelyMotion", never under reduced motion): created on
 * the press inside the button's `.sf-heart-fx`, each takes a short path (the card's heart sits in the photo's top right corner, so
 * its hearts go left and down, into the photo; the product page's go up) and is removed when its animation ends, with a 700 ms
 * failsafe. Pure decoration: no alt, hidden from screen readers, never takes a press, fixed size.
 */
type HeartArt = { pink: string; red: string };
function doodleHearts(button: HTMLElement, art: HeartArt) {
  const fx = button.querySelector<HTMLElement>(".sf-heart-fx");
  if (!fx || !livelyOn()) return;
  fx.replaceChildren();
  window.clearTimeout(Number(fx.dataset.t));
  const onCard = button.classList.contains("sf-card__wish");
  const paths = onCard
    ? [
        { src: art.pink, w: 12, h: 12, dx: -9, dy: 8, delay: 0 },
        { src: art.red, w: 12, h: 11, dx: -3, dy: 12, delay: 50 },
      ]
    : [
        { src: art.pink, w: 12, h: 12, dx: -8, dy: -9, delay: 0 },
        { src: art.red, w: 12, h: 11, dx: 8, dy: -9, delay: 50 },
      ];
  for (const d of paths) {
    const img = document.createElement("img");
    img.src = d.src;
    img.alt = "";
    img.width = d.w;
    img.height = d.h;
    img.decoding = "async";
    img.setAttribute("aria-hidden", "true");
    img.className = "sf-heart-fx__h";
    img.style.setProperty("--dx", `${d.dx}px`);
    img.style.setProperty("--dy", `${d.dy}px`);
    img.style.setProperty("--d", `${d.delay}ms`);
    img.addEventListener("animationend", () => img.remove(), { once: true });
    fx.appendChild(img);
  }
  fx.dataset.t = String(window.setTimeout(() => fx.replaceChildren(), 700));
}

/**
 * A short "it worked" flag for a button (flag "livelyMotion"): `flash()` turns `on` true for `ms` and back to false. One timer, cleared on
 * unmount and restarted by a second press. Never true when motion is off.
 */
export function useFlash(ms = 1600) {
  const [on, setOn] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flash = () => {
    if (!isOn("livelyMotion")) return;
    window.clearTimeout(timer.current);
    setOn(true);
    timer.current = window.setTimeout(() => setOn(false), ms);
  };
  return { on, flash };
}

/**
 * For a list whose lines can be taken out (the cart's): the pressed button goes with its line, so the keyboard moves to the first
 * button of the line that takes its place (the one before it when it was the last), or to `whenEmpty` once no line is left. `lines`
 * selects the lines on the page, in the order of `ids`. Call the returned function at the press that takes a line out; a line that
 * goes for any other reason moves nothing.
 */
export function useLineFocus(lines: string, ids: string[], whenEmpty: () => HTMLElement | null | undefined) {
  const leaving = useRef<{ id: string; at: number } | null>(null);
  useLayoutEffect(() => {
    const left = leaving.current;
    if (!left || ids.includes(left.id)) return;
    leaving.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const line = document.querySelectorAll(lines)[Math.min(left.at, ids.length - 1)];
    (line ? line.querySelector<HTMLElement>("button:not(:disabled)") : whenEmpty())?.focus({ preventScroll: true });
  });
  return (id: string) => {
    const at = ids.indexOf(id);
    leaving.current = document.querySelectorAll(lines)[at]?.contains(document.activeElement) ? { id, at } : null;
  };
}
