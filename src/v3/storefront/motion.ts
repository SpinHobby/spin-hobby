// Scripted shop motion (flag "actionMotion"). The rules every animation here follows, so later ones do too:
//  1. Only an answer to something the shopper just did (a press, a change they made). Nothing on page load, nothing that loops or
//     repeats by itself.
//  2. Short (about 300 to 650 ms) and never in the way: the action happens first and at once, the motion is decoration, and it never
//     delays the action or holds up the screen. Nothing is ever waited on.
//  3. Off for shoppers who set "reduce motion" (`calmMotion()` below; CSS uses prefers-reduced-motion: no-preference), and off with the
//     flag off. Check before starting, skip the motion when it says so.
//  4. Only transform and opacity (the one exception: a bar's width). Nothing moves the layout or adds sideways scroll.
//  5. Decoration is aria-hidden and pointer-events: none, never takes focus, and cleans itself up when it finishes or is cancelled.
//  6. Colours, shadows and timings come from the theme tokens (tokens.scss), not from here.
import { isOn } from "../../features";
import { prefersReducedMotion } from "../../components/hooks";

/** True when scripted motion may run: the flag is on and the shopper has not asked for less motion. */
export function calmMotion() {
  return isOn("actionMotion") && !prefersReducedMotion();
}

const FLY_MS = 600;
const SIZE = 56;
const MAX_FLIGHTS = 3;

/** The last thing the shopper pressed (its element and when), so a flight can start from it without every button telling us. */
let lastPress: { el: Element; at: number } | null = null;
let flownForPress = 0;
let arrivals: number[] = [];
let alive = 0;

/** Starts remembering presses; returns the stop function. Call once from the storefront while the flag is on. */
export function watchPresses() {
  const onPress = (e: Event) => {
    if (e.target instanceof Element) lastPress = { el: e.target, at: e.timeStamp };
  };
  document.addEventListener("click", onPress, true);
  return () => document.removeEventListener("click", onPress, true);
}

/** Milliseconds until the newest flight lands (0 when none is in the air): the cart button's bump waits for it. */
export function flightArrivesIn() {
  const now = performance.now();
  arrivals = arrivals.filter((t) => t > now);
  return arrivals.length ? Math.max(...arrivals) - now : 0;
}

const onScreen = (r: DOMRect) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;

/**
 * A small copy of the item's photo flies from the button that was pressed (or the photo beside it, when it is on screen) to the header's
 * cart button, along a gentle arc. `fallbackSrc` is used when no photo is near the button. Skips quietly when there is no photo, no
 * visible cart button, a flight already ran for this press, three are already in the air, or motion is off.
 */
export function flyToCart(root: HTMLElement | null, fallbackSrc: string | undefined) {
  if (!root || !calmMotion() || typeof Element.prototype.animate !== "function") return;
  const press = lastPress;
  if (!press || !press.el.isConnected || performance.now() - press.at > 1500) return;
  if (flownForPress === press.at || alive >= MAX_FLIGHTS) return; // one per press; rapid presses are capped
  const cart = root.querySelector<HTMLElement>(".sf-header .sf-cart-btn");
  const to = cart?.getBoundingClientRect();
  if (!to || !onScreen(to)) return;

  const holder = press.el.closest(".sf-card, .sf-row, .sf-pre, .sf-reach__card, .sf-pp, .sf-pick, .sf-mini");
  const img = holder?.querySelector<HTMLImageElement>("img");
  const src = img?.currentSrc || img?.src || fallbackSrc;
  if (!src) return;
  const button = press.el.closest("button, a") ?? press.el;
  const photoBox = img?.getBoundingClientRect();
  const from = photoBox && onScreen(photoBox) ? photoBox : button.getBoundingClientRect();
  if (!onScreen(from)) return;

  flownForPress = press.at;
  const startX = from.left + from.width / 2 - SIZE / 2;
  const startY = from.top + from.height / 2 - SIZE / 2;
  const endX = to.left + to.width / 2 - SIZE / 2;
  const endY = to.top + to.height / 2 - SIZE / 2;
  const lift = Math.min(90, Math.abs(endX - startX) / 4 + 30);

  const el = document.createElement("img");
  el.className = "sf-fly";
  el.src = src;
  el.alt = "";
  el.setAttribute("aria-hidden", "true");
  root.appendChild(el);
  alive += 1;
  const arrival = performance.now() + FLY_MS;
  arrivals.push(arrival);
  const done = () => {
    el.remove();
    alive = Math.max(0, alive - 1);
    arrivals = arrivals.filter((t) => t !== arrival);
  };
  try {
    const anim = el.animate(
      [
        { transform: `translate(${startX}px, ${startY}px) scale(1)`, opacity: 1 },
        {
          transform: `translate(${(startX + endX) / 2}px, ${Math.min(startY, endY) - lift}px) scale(0.7)`,
          opacity: 1,
          offset: 0.5,
        },
        { transform: `translate(${endX}px, ${endY}px) scale(0.2)`, opacity: 0 },
      ],
      { duration: FLY_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "both" },
    );
    anim.onfinish = done;
    anim.oncancel = done;
  } catch {
    done();
  }
}
