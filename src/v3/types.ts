import type { TopSeries } from "../components/shop/SeriesTiles";
import type { StorefrontLayout } from "./storefront/layout";
import type { PhotoFrame } from "./photo";
// Mirrors design_handoff_spinhobby_storefront/shared/api-types.ts and the
// Supabase `store-api` edge function responses.

export type ProductStatus = "in" | "low" | "pre" | "out";
export type SortKey = "new" | "release" | "price_asc" | "price_desc" | "pop";
export type Availability = "auto" | "preorder" | "backorder" | "hidden";

export interface Product {
  id: string;
  variationId: string;
  name: string;
  series: string | null;
  character: string | null;
  /** The version its box names ("Flower Dress") and what kind of product it is ("Prize Figure", "Plush", "Keychain"), when the shop knows them. */
  version?: string | null;
  productType?: string | null;
  category: string | null;
  categoryId?: string | null;
  images: string[];
  /** Which of `images` are transparent cut-outs: shown on the shop background. */
  cutouts?: string[];
  /** Photos an admin moved or zoomed inside their square, by address (the rest sit in the middle). */
  frames?: Record<string, PhotoFrame>;
  /** What a photo shows, in words, by address (the server leaves the key out when no photo has any): use photoAlt, which falls back to the name. */
  alts?: Record<string, string>;
  /** Where the face is in a photo, by address: a large, cropped picture of it is framed there (photo.ts focusOf). Home page banner only. */
  focus?: Record<string, PhotoFrame>;
  priceCents: number;
  compareAtCents: number | null;
  currency: "CAD";
  status: ProductStatus | "closed" | string;
  stockCount: number | null;
  /** Sold out for now because the last one is kept for a shopper who asked for it (the server leaves the key out otherwise). */
  kept?: boolean;
  releaseMonth: string | null;
  orderByDate: string | null;
  rank: number | null;
  maxPerCustomer: number | null;
  /** Its 3D model, only when it has one shown on the website (the server leaves the key out otherwise). */
  model?: ProductModel;
  /** Added: Square's date when Square knows the product, else when it reached our database (the admin list shows this one). */
  createdAt?: string | null;
  /** Admin list: the day the product was added in Square (null for a product entered here and not moved to Square yet). */
  squareCreatedAt?: string | null;
  /** Admin list: when the product reached our database (its first sync, or the day it was entered here). */
  addedHereAt?: string | null;
  /** Wishlist only: when the shopper saved it (GET /wishlist's own field; absent elsewhere). */
  addedAt?: string | null;
  // Admin-only enrichments (present on /admin/products).
  janCode?: string | null;
  /** The entry in the series list this product belongs to (admin catalog list). */
  seriesId?: string | null;
  availability?: Availability | null;
  isFeatured?: boolean;
  sortOrder?: number;
  /** Position on the homepage (1 = first) for a featured product shoppers can see; null/absent otherwise (admin catalog list). */
  frontPage?: number | null;
  source?: "square" | "manual";
  /** Where the first photo is kept: Square, our own storage, somewhere else, or nowhere (admin catalog list). */
  photoSource?: "square" | "storage" | "external" | "none";
  /** On a hand-entered product that was moved into Square: the id of its Square replacement. */
  replacedBy?: string | null;
  description?: string | null;
  alertsWaiting?: number;
  /** Hand-entered products: units of paid pre-orders still to be sent, which the shop keeps back from the count. */
  reservedPreorders?: number;
  // Admin catalog list (/admin/catalog) only.
  state?: AdminState;
  manufacturer?: string | null;
  /** The product line ("Relax Time", "Luminasta"). */
  productLine?: string | null;
  /** The item's condition and its box's, as stored (productConditions.ts has their words), and whether the photos show the very box sold. */
  condition?: string | null;
  boxCondition?: string | null;
  photosShowBox?: boolean;
  isActive?: boolean;
  isVisible?: boolean;
  sellable?: boolean;
  sku?: string | null;
  variationCount?: number;
  variations?: ProductVariation[];
  /** Its own packed size (grams, cm) for courier rates; null uses its category's or the shop's. Absent from an API older than it. */
  parcelWeightG?: number | null;
  parcelLengthCm?: number | null;
  parcelWidthCm?: number | null;
  parcelHeightCm?: number | null;
  updatedAt?: string | null;
  syncedAt?: string | null;
}

/**
 * A product's 3D model (GET /square/catalog/:id `item.model`, GET /products `items[].model`): the address of its .glb file, kept outside the
 * shop, and what it is. `label` is the model's own sentence about itself, always shown with it. `heightMm` is the item's real height (null:
 * not known, so no AR view is offered). The shop's model files are written in metres at real size, so the viewer never rescales them.
 */
export interface ProductModel {
  url: string;
  /** box: built from photos of the box's faces; scan: measured from many photos; ai: made by AI from photos. */
  kind: "box" | "scan" | "ai";
  label: string;
  heightMm: number | null;
  /** An optional still picture of the model, shown while it loads. */
  posterUrl: string | null;
}

/** What an admin sees an item as: the storefront status, or why shoppers can't see/buy it. */
export type AdminState = "in" | "low" | "out" | "pre" | "closed" | "unavailable" | "hidden" | "retired";

export interface ProductVariation {
  id: string;
  name: string | null;
  sku: string | null;
  priceCents: number;
  sellable: boolean;
  stockCount: number | null;
  isDefault: boolean;
}

export interface ProductPage {
  success: true;
  items: Product[];
  cursor?: string;
  total: number;
  /** A search that found nothing as typed: the same search with its typos fixed, when that one finds something. */
  didYouMean?: string;
  /** Nothing matched as typed, so these are products a typo or two away ("hatsne" found Hatsune). */
  closeMatches?: boolean;
  /** Filters the server read out of a search's words ("under $50", "in stock"), to show next to the results. */
  understood?: string[];
  /** The series a search's results fall in ("miku": Vocaloid and The Quintessential Quintuplets), most items first. Only for a search's
   *  first page, with two or more series, and not when the search is already narrowed to one series. */
  seriesMatches?: SeriesMatch[];
  /** For a list of one series (?series=): how the shop writes its name, and its Japanese title if its alternate names have one.
   *  Older servers send nothing. */
  seriesNames?: { name: string; japanese: string | null };
}

/** One series a search's results fall in: how many of them, the character the search named (if it named one) and one item's photo. */
export interface SeriesMatch {
  name: string;
  /** The series' address form ("the-quintessential-quintuplets"), for ?series= and /series/<slug>. */
  slug: string;
  count: number;
  character: string | null;
  image: string | null;
}

export interface HeroSlide {
  id: string;
  headline: string;
  subheading: string | null;
  image_url: string | null;
  link_url: string | null;
  sort_order: number;
  is_visible: boolean;
  /** Banner ad fields (components/shop/adRules.ts); absent from a shop older than them. */
  label?: string | null;
  button_text?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  /** The event the ad waits for (its id stays when the event is deleted); null is an ad tied to none. */
  event_id?: string | null;
  backdrop?: "products" | "photo" | "chosen";
  /** The point of the photo in `image_url` to keep in view (0-100 % across and down), and how far in. */
  photo_focus?: { x: number; y: number; zoom: number } | null;
  product_ids?: string[];
  /** The products whose photos show behind the ad (home page only). */
  products?: Product[];
}

export interface StoreEvent {
  id: string;
  name: string;
  /** Where it is held, and its own website (https); both absent until saved, and from a shop older than them. */
  venue?: string | null;
  link?: string | null;
  city: string | null;
  start_date: string | null;
  end_date: string | null;
  booth_info: string | null;
  /** Staff marked the event as certain, so a banner ad tied to it may show; absent until saved, and from a shop older than it. */
  is_confirmed?: boolean;
  is_visible: boolean;
  sort_order: number;
}

export interface ShopCategory {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  isVisible?: boolean; // admin only
  productCount?: number; // admin only: products directly in this category
  /** Admin only: the packed size of one product here (grams, cm) for courier rates; null inherits the parent's or the shop's. */
  parcelWeightG?: number | null;
  parcelLengthCm?: number | null;
  parcelWidthCm?: number | null;
  parcelHeightCm?: number | null;
}

export interface Homepage {
  success: true;
  slides: HeroSlide[];
  featuredItems: Product[];
  preorders: Product[];
  ranking: Product[];
  newInStock: Product[];
  /** What sold lately, with a photo ("Recently sold"); absent from a shop older than it. */
  recentlySold?: Product[];
  /** The series with the most to buy now, each with a photo ("Shop by series"); absent from a shop older than it. */
  topSeries?: TopSeries[];
  events: StoreEvent[];
  categories?: ShopCategory[];
  /** Two numbers for the promo cards beside the hero, worked out by the server over the whole catalog. */
  promos?: { closingSoon: number; maxDiscountPct: number };
}

/** `accountant` only looks at Admin > Audit. */
export type Role = "customer" | "accountant" | "staff" | "owner";
export interface AppUser {
  id: string;
  email: string;
  role: Role;
  firstName?: string | null;
  lastName?: string | null;
  /** May open Admin > Audit: every owner and accountant, and staff the owner allowed. */
  canAudit?: boolean;
  /** Confirmed their email with a code (or signed in with Google/Discord). Needed to use points and buy limited items, not to shop. */
  emailVerified?: boolean;
  /** Saw or skipped the welcome step after signing up. A session saved before this existed has no value: treat it as welcomed. */
  welcomed?: boolean;
  phone?: string | null;
}

export type OrderStatus = "pending" | "paid" | "preorder_reserved" | "fulfilled" | "shipped" | "cancelled" | "refunded";

/** An order's stage by the shop's own rule (the server's order-stage.ts), which tells pickups and cancelled orders apart. */
export type OrderStage =
  "pending" | "to_ship" | "to_pick_up" | "ready_for_pickup" | "picked_up" | "shipped" | "preorder" | "cancelled" | "refunded";

export interface OrderItem {
  id: number;
  square_item_id: string;
  square_variation_id: string;
  name: string;
  image_url: string | null;
  unit_price_cents: number;
  quantity: number;
  is_preorder: boolean;
}

export interface Address {
  firstName?: string;
  lastName?: string;
  name?: { first?: string; last?: string };
  address1?: string;
  address2?: string;
  address?: { primary?: string; secondary?: string };
  city?: string;
  province?: string;
  postalCode?: string;
  country?: string;
  phone?: string;
}

export interface Order {
  id: number;
  status: OrderStatus;
  /** Staff only: a shopper's own orders come without it. */
  provider?: "paypal" | "square";
  currency?: "CAD";
  subtotal_cents: number;
  /** What a discount code took off (0 without one); total = subtotal - discount + shipping + tax. */
  discount_code?: string | null;
  discount_cents?: number;
  /** The code gave free shipping, not money off (discount_cents is 0). Absent for every other order. */
  free_shipping_code?: boolean;
  shipping_cents: number;
  tax_cents: number;
  total_cents: number;
  shipping_method: "standard" | "express";
  /** The courier option chosen at checkout; null on older orders and flat-price ones. */
  shipping_carrier?: string | null;
  shipping_service?: string | null;
  shipping_days?: number | null;
  /** "pickup": collected in Calgary, so nothing is shipped (shipping_address then only says who collects it). */
  delivery_method?: "ship" | "pickup" | null;
  gift_message?: string | null;
  gift_hide_prices?: boolean | null;
  tracking_number: string | null;
  carrier: string | null;
  shipped_at: string | null;
  /** When the payment was confirmed; null for a checkout that was never paid. */
  paid_at?: string | null;
  billing_email: string;
  billing_address?: Address | null;
  shipping_address?: Address | null;
  created_at: string;
  /** The order's stage by the shop's own rule (OrderStage). Staff opening an order of their own get it in the list only. */
  stage?: OrderStage;
  /** What the shopper got back so far (sent where `stage` is). */
  refunded_cents?: number;
  /** Paid after it had been cancelled, and the shop is still checking its items (sent where `stage` is). */
  after_cancel?: boolean;
  /** Not on GET /orders: a shopper's list has no items. */
  order_items?: OrderItem[];
}

/** One step in an order's history (placed, paid, shipped...), as GET /orders/:id returns them. */
export interface OrderEvent {
  id: number;
  event_type: string;
  /** On a "refunded" step, what went back. */
  data?: { amount_cents?: number } | null;
  created_at: string;
}

/** GET /orders/:id: an order with its items and status history. */
export type OrderDetail = Order & { order_items: OrderItem[]; order_events: OrderEvent[] };

export interface Dashboard {
  success: true;
  salesTodayCents: number;
  toShip: number;
  oldestToShipDays: number;
  openPreorders: number;
  preorderProducts?: number;
  ordersToday?: number;
  reservedUnits: number;
  lowStock: number;
  alertsWaiting: number;
  toShipList: Pick<Order, "id" | "billing_email" | "total_cents" | "status" | "created_at">[];
  lowStockList: {
    id: string;
    name: string;
    variation_id: string;
    stock_count: number | null;
    status: string;
    order_by_date: string | null;
    /** Shoppers waiting for a restock email. */ alerts_waiting?: number;
  }[];
  closingPreorders: {
    id: string;
    name: string;
    variation_id: string;
    stock_count: number | null;
    status: string;
    order_by_date: string | null;
  }[];
}

/** The sizes product photos can be kept at: the longest side, in pixels. */
export type PhotoSide = 2048 | 3072 | 4096;

export interface StoreSettings {
  payment_provider: "paypal" | "square";
  shipping_standard_cents: number;
  shipping_express_cents: number;
  free_shipping_threshold_cents: number;
  low_stock_threshold: number;
  fx_cad_usd: number;
  handling_days_min: number;
  handling_days_max: number;
  maintenance_mode: boolean;
  maintenance_message: string | null;
  /** The storefront's Shop playlist (a YouTube playlist id); null hides the button. */
  music_playlist_id?: string | null;
  /** Live courier rates: where parcels leave from, and the default packed size of one item (grams, cm). */
  ship_from_postal?: string | null;
  ship_from_city?: string | null;
  ship_from_province?: string | null;
  parcel_weight_g?: number;
  parcel_length_cm?: number;
  parcel_width_cm?: number;
  parcel_height_cm?: number;
  packaging_weight_g?: number;
  /** Whether the server has an EasyPost key (EASYPOST_API_KEY). */
  easypost_configured?: boolean;
  /** The storefront layout (Admin > Homepage > Page layout), always complete. */
  storefront_layout?: StorefrontLayout;
  /** The storefront's look (Admin > Homepage > Theme). */
  storefront_theme?: string;
  /** The longest side product photos are kept at (Admin > Settings > Photo size): null until chosen, missing from a server older than the setting. */
  photo_max_side?: PhotoSide | null;
}

export interface Readiness {
  appAndLocationConnected: boolean;
  catalogAndInventorySyncing: boolean;
  webhookKeySet: boolean;
  /** Square is in live mode, so real cards are charged (false means the sandbox). */
  liveMode: boolean;
  threeDSecureEnabled: boolean;
  activeProvider?: "paypal" | "square";
  lastSyncAt: string | null;
}
