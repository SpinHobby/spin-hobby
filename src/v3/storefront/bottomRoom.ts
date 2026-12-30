// Room taken at the bottom of the screen by the product page's phone buy bar (flag stickyBuyBar). The bar sets --sf-bottom-room on
// the page's root while it is up and fires this event when it changes, so floating things (the music player) can keep clear of it.

export const BOTTOM_ROOM_EVENT = "sf-bottom-room";

/** The room at the bottom in pixels (0 without the bar). */
export function bottomRoom(): number {
  if (typeof document === "undefined") return 0;
  return parseFloat(document.documentElement.style.getPropertyValue("--sf-bottom-room")) || 0;
}
