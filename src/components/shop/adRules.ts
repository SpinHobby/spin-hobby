import { isOn } from "../../features";
import { shopDay } from "../../shopTime.js";
import type { PhotoFrame } from "../../v3/photo";
import type { Product, StoreEvent } from "../../v3/types";
import { noPrice } from "./priceOnRequest";

/** How many product photos sit behind one ad. Keep in step with spin-hobby-server src/modules/admin/homepage/banner.ts. */
export const BACKDROP_PHOTOS = 5;
/** The most ads the banner holds. */
export const MAX_ADS = 10;
/** How many ads at once a shopper is likely to see; the Admin says so when more are showing. */
export const SEEN_ADS = 4;
/** The most products an admin picks for one ad. */
export const MAX_PICKED = 12;

/** The id of the ad the website makes itself (`productsHero`). */
export const PRODUCTS_HERO_ID = "products-hero";

export type AdBackdrop = "products" | "photo" | "chosen";

/** One ad of the home page banner, as the shop sends it (snake_case: the hero_slides table). */
export interface BannerAd {
  id: string;
  headline: string;
  subheading: string | null;
  image_url: string | null;
  /** The point of the photo in `image_url` to keep in view, and how far in; absent or null: its middle. */
  photo_focus?: PhotoFrame | null;
  link_url: string | null;
  /** The small tag above the headline ("Pre-orders"). */
  label?: string | null;
  button_text?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  backdrop?: AdBackdrop;
  product_ids?: string[];
  /** The products whose photos show behind the ad (sent by the shop for the home page). */
  products?: Product[];
  /** One of the welcome ads the shop sends while no ad of its own is live. */
  is_default?: boolean;
}

/** What shows behind an ad: its own photo, product photos, or the mascot when the shop has nothing to show. */
export function backdropOf(
  ad: BannerAd,
): { kind: "photo"; url: string; focus?: PhotoFrame | null } | { kind: "products"; products: Product[] } | { kind: "mascot" } {
  // a shop older than the `backdrop` field: a slide with a photo shows it
  if (ad.image_url && (ad.backdrop ?? "photo") === "photo") return { kind: "photo", url: ad.image_url, focus: ad.photo_focus };
  const products = (ad.products ?? []).filter((p) => p.images.length > 0).slice(0, BACKDROP_PHOTOS);
  return products.length ? { kind: "products", products } : { kind: "mascot" };
}

/** A welcome ad the shop fills in while no ad is live (a shop older than `is_default` still names them "default-0", "default-1"...). */
export const isWelcomeAd = (ad: Pick<BannerAd, "id" | "is_default">) => !!ad.is_default || ad.id.startsWith("default-");

/**
 * The banner while no ad is live (flag "productsHero"): one statement beside a few items a shopper can buy today, the first ones of
 * `products`. Pre-orders stay out: "when it's gone" is about what is on the shelf. Null with the flag off, or with nothing to show.
 */
export function productsHero(products: Product[]): BannerAd | null {
  if (!isOn("productsHero")) return null;
  const onShelf = products.filter((p) => (p.status === "in" || p.status === "low") && !noPrice(p) && p.images.length > 0);
  const shown = [...new Map(onShelf.map((p) => [p.id, p])).values()].slice(0, BACKDROP_PHOTOS);
  if (!shown.length) return null;
  return {
    id: PRODUCTS_HERO_ID,
    headline: "One of each. When it's gone, it's gone.",
    subheading: null,
    image_url: null,
    link_url: null,
    backdrop: "products",
    products: shown,
  };
}

/** What the home page banner shows: the live ads, or the products hero in place of the welcome ads (`more`: further items it may use). */
export function bannerAds(ads: BannerAd[], more: Product[]): BannerAd[] {
  if (!ads.every(isWelcomeAd)) return ads;
  // the welcome ads' own products come first: they carry the point each photo is framed on
  const hero = productsHero([...ads.flatMap((ad) => ad.products ?? []), ...more]);
  return hero ? [hero] : ads;
}

/** Whether an ad shows at `now`: inside its dates (the Visible switch is separate). */
export function adTiming(ad: Pick<BannerAd, "starts_at" | "ends_at">, now = new Date()): "live" | "waiting" | "ended" {
  if (ad.ends_at && new Date(ad.ends_at) <= now) return "ended";
  if (ad.starts_at && new Date(ad.starts_at) > now) return "waiting";
  return "live";
}

/**
 * Why the event an ad is tied to keeps it off the home page, in words for the Admin; null when it does not (or the ad is tied to
 * none). Keep in step with homepage() in spin-hobby-server src/modules/catalog/catalog.service.ts, which decides what shoppers get.
 */
export function eventHold(ad: { event_id?: string | null }, events: StoreEvent[], now = new Date()): string | null {
  if (!ad.event_id) return null;
  const event = events.find((e) => e.id === ad.event_id);
  if (!event) return "Waiting: its event is no longer in the list";
  const lastDay = event.end_date ?? event.start_date;
  if (lastDay && lastDay < shopDay(now)) return "The event is over: no longer showing";
  if (!event.is_visible) return "Waiting: the event is hidden";
  return event.is_confirmed ? null : "Waiting: the event is not confirmed";
}

/**
 * The products behind each ad, worked out the way the shop does for the home page (banner.ts `dealBackdrops`), for the Admin's
 * preview: picked products in the order picked; the others share the recent products, each taking the next few.
 */
export function dealBackdrops(ads: BannerAd[], all: Product[], pool: Product[]): Product[][] {
  const byId = new Map(all.map((p) => [p.id, p]));
  let next = 0;
  return ads.map((ad) => {
    if ((ad.backdrop ?? (ad.image_url ? "photo" : "products")) === "photo") return [];
    const picked =
      ad.backdrop === "chosen" ? (ad.product_ids ?? []).flatMap((id) => byId.get(id) ?? []).filter((p) => p.images.length) : [];
    if (picked.length) return picked;
    if (!pool.length) return [];
    const dealt: Product[] = [];
    for (let i = 0; i < Math.min(BACKDROP_PHOTOS, pool.length); i += 1) dealt.push(pool[(next + i) % pool.length]);
    next += dealt.length;
    return dealt;
  });
}
