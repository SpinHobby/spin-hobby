import { isOn } from "../../features";

/**
 * The storefront layout the owner picks in Admin > Homepage > Page layout. The API always sends it complete (defaults filled in), and
 * the server checks every value (spin-hobby-server src/modules/admin/settings/layout.ts); keep the two in step.
 */
export type LayoutSection =
  "hero" | "trust" | "preorders" | "lists" | "series" | "recent" | "under35" | "fresh" | "shop" | "sold" | "about" | "events";
export type ProductView = "grid" | "compact" | "list";

export interface StorefrontLayout {
  /** Homepage blocks in order; a hidden one isn't shown. The product grid ("shop") is never hidden. */
  sections: { id: LayoutSection; visible: boolean }[];
  /** How products are listed until a shopper picks a view themselves. */
  productView: ProductView;
  /** Product cards per row on a wide screen ("auto": as many as fit). Phones always show two. */
  columns: "auto" | 3 | 4 | 5 | 6;
  /** Square photos, or taller than wide (3:4). */
  imageShape: "square" | "portrait";
  /** Where categories and filters sit on a computer; "hidden" puts them behind the Filters button, as on a phone. */
  sidebar: "left" | "right" | "hidden";
  /** How wide the page gets on a big screen. */
  width: "standard" | "wide" | "full";
  /** The thin bar at the very top (free shipping, account links). */
  announcementBar: boolean;
  /** The header logo: the original badge picture, or the clean wordmark (ShopLogo.tsx). */
  logo: "badge" | "wordmark";
  /** The owner's message for the top bar while it is live, in place of the free-shipping line (AnnouncementBar.tsx); null: none.
   *  Older servers send nothing. */
  announcement?: Announcement | null;
  /** The sponsorship badge in the top bar while it is live (SponsorBadge.tsx); null: none. Older servers send nothing. */
  sponsor?: Sponsor | null;
}

/** A line the owner writes for the top bar, as the server checked it (spin-hobby-server src/modules/admin/settings/bar-line.ts). */
export interface BarLine {
  /** Plain text, one line. */
  text: string;
  /** A path on this site ("/sale") or an https:// address; null for none. */
  link: string | null;
  /** ISO times; null: no limit that way. */
  startsAt: string | null;
  endsAt: string | null;
}

/** The owner's top-bar message, at most ANNOUNCEMENT_MAX_TEXT characters. */
export interface Announcement extends BarLine {
  /** Show the time left until endsAt. */
  countdown: boolean;
}

/** The longest announcement the server takes. */
export const ANNOUNCEMENT_MAX_TEXT = 140;

/** The badge for an event the shop sponsors ("Sponsor of ..."), at most SPONSOR_MAX_TEXT characters. */
export interface Sponsor extends BarLine {
  /** The owner's tick that the event has allowed it; the server stores no badge without it. */
  allowed: boolean;
}

/** The longest sponsor badge the server takes. */
export const SPONSOR_MAX_TEXT = 40;

export const DEFAULT_LAYOUT: StorefrontLayout = {
  // in the server's own default order, so any other order is one the owner chose (homeSections)
  sections: (
    ["hero", "trust", "preorders", "lists", "series", "recent", "fresh", "under35", "shop", "sold", "about", "events"] as const
  ).map((id) => ({
    id,
    visible: true,
  })),
  productView: "grid",
  columns: "auto",
  imageShape: "square",
  sidebar: "left",
  width: "standard",
  announcementBar: true,
  logo: "badge",
  announcement: null,
  sponsor: null,
};

const orderOf = (sections: StorefrontLayout["sections"]) => sections.map((s) => s.id).join();
/** Without the two newer blocks, which the server may leave out or, for a layout saved before they existed, put at the end. */
const withoutNewer = (sections: StorefrontLayout["sections"]) => sections.filter((s) => s.id !== "fresh" && s.id !== "under35");
const DEFAULT_ORDER = orderOf(withoutNewer(DEFAULT_LAYOUT.sections));
/** The orders in which nobody has moved "Added this week": the default, and a default order that was saved before the newer blocks. */
const FRESH_NOT_MOVED = [orderOf(DEFAULT_LAYOUT.sections), `${DEFAULT_ORDER},fresh,under35`];

const moveBefore = (sections: StorefrontLayout["sections"], id: LayoutSection, before: LayoutSection) => {
  const moved = sections.filter((s) => s.id === id);
  return sections.filter((s) => s.id !== id).flatMap((s) => (s.id === before ? [...moved, s] : [s]));
};

/**
 * The blocks as the home page shows them, as long as they are in the default order. With the flag "priceEntries" on, "Added this week"
 * stands just above the series tiles and price entries, so the newest items come first. With the flag "eventsBand" on, the events band
 * (EventsBand.tsx) stands just above the product grid. The server always sends a whole layout, saved or not, so the order is what tells
 * whether the owner chose it; an order of the owner's own is kept.
 */
export function homeSections(sections: StorefrontLayout["sections"]): StorefrontLayout["sections"] {
  let shown = sections;
  if (isOn("priceEntries") && FRESH_NOT_MOVED.includes(orderOf(sections))) shown = moveBefore(shown, "fresh", "series");
  if (isOn("eventsBand") && orderOf(withoutNewer(sections)) === DEFAULT_ORDER) shown = moveBefore(shown, "events", "shop");
  return shown;
}

/** What each block is called in the admin. */
export const SECTION_LABELS: Record<LayoutSection, { name: string; hint: string }> = {
  hero: { name: "Hero banner", hint: "The big slides at the top (Hero slides below)" },
  trust: { name: "Why shop with us", hint: "Short reasons to trust the shop" },
  preorders: { name: "New pre-orders", hint: "A scrolling row of the newest pre-orders" },
  lists: { name: "Weekly ranking + Just arrived", hint: "Two side-by-side lists" },
  series: {
    name: "Shop by series",
    hint: "Photo tiles of the series with the most to buy (shows with three series or more), and Shop by price under them (only while the price entries feature is on)",
  },
  recent: { name: "Recently viewed", hint: "What this shopper looked at lately (only shows once they have)" },
  under35: {
    name: "Under $35",
    hint: "A scrolling row of items to buy under $35 CAD (shows with four or more; only while the Under $35 feature is on)",
  },
  fresh: {
    name: "Added this week",
    hint: isOn("priceEntries")
      ? "A scrolling row of items to buy that were added in the last 7 days, or 14 (shows with four or more; only while the Added this week feature is on). The home page shows it just above Shop by series until you change the order of the blocks here"
      : "A scrolling row of items to buy that were added in the last 7 days, or 14 (shows with four or more; only while the Added this week feature is on)",
  },
  shop: { name: "Product grid", hint: "The catalog itself; it can move but never hides" },
  sold: { name: "Recently sold", hint: 'Sold items, greyed, each with "Ask us to find one" (only shows once something has sold)' },
  about: { name: "About the shop", hint: "Shop by type and popular series links" },
  events: {
    name: "Meet us at the con",
    hint: isOn("eventsBand")
      ? "How many events the shop has been at, the next one and your booth photos. The home page shows it just above the product grid until you change the order of the blocks here; hiding it hides it on every page"
      : "Upcoming events; hiding it hides it on every page",
  },
};

/** The attributes that switch the storefront's layout CSS (storefront.scss, "Page layout"). */
export function layoutAttrs(layout: StorefrontLayout) {
  return {
    "data-columns": String(layout.columns),
    "data-shape": layout.imageShape,
    "data-sidebar": layout.sidebar,
    "data-width": layout.width,
  };
}
