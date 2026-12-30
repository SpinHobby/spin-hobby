// The website's own analytics: anonymous counts of each shopping step (a visit, a product viewed, added to the cart, checkout opened),
// sent to our API in small batches. No cookies, no ids, nothing that identifies a person; paid orders are counted by the API itself.
// Admin pages aren't counted, nor browsers that ask not to be tracked (Do Not Track / Global Privacy Control). Also reports errors
// from shoppers' browsers to the API, which passes them to the server's error reporting. Each batch also says where the visit came
// from (src/lib/attribution.ts), so the counts can be split by source.
import { API_URL } from "./api";
import { isOn } from "../features";
import { optedOut, rememberVisitSource, visitSource } from "./attribution";
import { joinTest, testsJoined } from "./experiments";

type OldStep = "visit" | "product_view" | "add_to_cart" | "checkout_view";
// The Finds and Faces names, and one per home page block a product is opened from (src/v3/storefront/homeClicks.ts). An older server
// rejects a whole batch that holds a name it doesn't know, so these are only sent once the "findsEvents" flag is on (the owner turns it
// on after the server that knows them is released).
const NEW_STEPS = [
  "face_pick",
  "corner_view",
  "toast_cart_click",
  "reach_add",
  "follow_submit",
  "sold_open",
  "home_click_fresh",
  "home_click_under35",
  "home_click_faces",
  "home_click_banner",
  "home_click_wall",
  "home_click_preorders",
  "home_click_ranking",
  "home_click_arrived",
  "home_click_series",
  "home_click_recent",
  "home_click_grid",
  "home_click_sold",
  "sold_similar_click",
] as const;
type NewStep = (typeof NEW_STEPS)[number];
export type HomeClick = Extract<NewStep, `home_click_${string}`>;
type Step = OldStep | NewStep;
const isNewStep = (name: Step): name is NewStep => (NEW_STEPS as readonly string[]).includes(name);

// npm run dev sends nothing (VITE_ANALYTICS_IN_DEV=1 to try it), so local clicking doesn't fill the funnel with half its steps
const inDev = import.meta.env.DEV && !import.meta.env.VITE_ANALYTICS_IN_DEV;
const counted = () => !inDev && !location.pathname.startsWith("/admin") && !optedOut();

const queue: { name: Step; productId?: string }[] = [];
let timer: number | undefined;

function send(path: string, body: unknown) {
  // keepalive lets it finish even when the page is closing
  void fetch(`${API_URL}${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
    keepalive: true,
  }).catch(() => undefined);
}

function flush() {
  window.clearTimeout(timer);
  timer = undefined;
  // an older API reads only `events`, so the source and the traffic tests cost it nothing
  while (queue.length) send("/analytics/events", { events: queue.splice(0, 20), source: visitSource(), tests: testsJoined() });
}

/** Counts one shopping step (with its product, for views and add-to-carts). Batched; sent within a few seconds or when the page closes. */
export function track(name: Step, productId?: string) {
  if (!counted()) return;
  if (isNewStep(name) && !isOn("findsEvents")) return;
  queue.push(productId ? { name, productId } : { name });
  timer ??= window.setTimeout(flush, 3000);
}

/** One visit per browser tab session. */
function countVisit() {
  try {
    if (sessionStorage.getItem("spinhobby-visit")) return;
    sessionStorage.setItem("spinhobby-visit", "1");
  } catch {
    /* storage blocked: count it anyway */
  }
  track("visit");
}

/**
 * One "checkout opened" per browser tab session for the same cart: reloading or revisiting checkout with the same
 * items and quantities doesn't count again, but changing the cart and opening checkout again does. `cartKey` is
 * just the item ids and quantities joined into a string — nothing that identifies a person.
 */
export function countCheckoutView(cartKey: string) {
  try {
    if (sessionStorage.getItem("spinhobby-checkout") === cartKey) return;
    sessionStorage.setItem("spinhobby-checkout", cartKey);
  } catch {
    /* storage blocked: count it anyway */
  }
  track("checkout_view");
}

let reported = 0;
/** Sends an error from this browser to the API (at most 5 per page, so a loop can't flood it). Also used by src/ErrorScreen.tsx. */
export function reportError(message: string, stack?: string) {
  if (inDev || reported >= 5 || !message) return;
  reported++;
  send("/client-errors", {
    message: message.slice(0, 500),
    stack: stack?.slice(0, 4000),
    page: location.pathname,
    release: import.meta.env.VITE_RELEASE || undefined,
  });
}

/** Starts counting (a visit) and catching errors. Called once when the site opens. */
export function startAnalytics() {
  // kept even in npm run dev, so a test checkout on a local copy carries a source
  rememberVisitSource();
  // before the visit is counted, so it counts for the version too (the box art test starts with the store settings: v3/storeConfig.ts)
  joinTest("banner_rotation");
  if (inDev) return;
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  if (counted()) countVisit();
  window.addEventListener("error", (e) => reportError(e.message, e.error instanceof Error ? e.error.stack : undefined));
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason;
    reportError(r instanceof Error ? r.message : String(r ?? "Unhandled rejection"), r instanceof Error ? r.stack : undefined);
  });
}
