/**
 * The shop's product cards, shared so every page shows products the same way (the homepage, a category, search, the wishlist,
 * an account page). Each takes a `Product` and the shop's `CardActions` (add to cart, wishlist, open...). See README.md and
 * http://localhost:3000/ui-kit (Shop tab) for each one live.
 *
 * - Each card's one button adds to the cart. On a grid card it is a small round button beside the price (a cart with a plus;
 *   its words are still there for screen readers), so a page of products shows photos and prices, not a wall of buttons, and
 *   "Buy now" is on the product page. List cards keep the button with its words, and show "Buy now" when the page gives
 *   `onBuyNow`.
 * - ProductCard: the main card. `layout="vertical"` (default: the photo on top, for grids) or `layout="horizontal"` (the photo on
 *   the left, for lists like the wishlist), where `meta`, `actions` and `onRemove` add a page's own line and buttons.
 * - PreorderCard: the slim card in the homepage's "New pre-orders" row.
 * - ProductRow: one line in the shop's list view.
 * - MiniRow: a small line with a thumbnail (weekly ranking, just arrived).
 * - CardAction: a pill (or round icon) button for a horizontal card's `actions` ("Add a note", "Move", share...).
 * - SmallSeries: the series above the name on the small cards (PreorderCard, MiniRow, RecentlySold).
 * - PriceTag, ProductImage, ProductLink: the pieces the cards are made of, for building something new.
 */
import { HEART_ART } from "../../v3/mascots";
import { livelyOn, mainPhotoReady, markJustOn, runPageTransition, runPhotoTransition, useFlash, useImageWait } from "../hooks";
import {
  dayLabel,
  discountPct,
  price,
  priceParts,
  monthLabel,
  normalizeStatus,
  STATUS_META,
  statusLabel,
  statusShort,
  type Currency,
} from "../../v3/format";
import { useRef, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";
import type { Product } from "../../v3/types";
import { productPath } from "../../v3/storefront/data";
import { isSquarePhoto, photoAlt, productPhoto, resized } from "../../v3/photo";
import { isOn } from "../../features";
import { RollNumber } from "../RollNumber";
import { shortName } from "./productName";
import { closingLabel } from "../../v3/storefront/nudges";
import { askHref, noPrice } from "./priceOnRequest";
import { ShopIcon, type ShopIconName } from "./Icons";
import "../../v3/storefront/storefront.scss";
import "../styles/shop.scss";

export interface CardActions {
  currency: Currency;
  inCart: (p: Product) => boolean;
  wished: (p: Product) => boolean;
  onAdd: (p: Product) => void;
  /** Straight to checkout with just this item, leaving the cart alone. Leave it out and cards show no "Buy now" button. */
  onBuyNow?: (p: Product) => void;
  onNotify: (p: Product) => void;
  onWish: (p: Product) => void;
  onOpen: (p: Product) => void;
  /**
   * Shows the cart. With it, the round button of a product that is already in the cart opens the cart; without it, that button
   * adds another one, as before. Most items are one of a kind, so a second tap should not quietly add a second.
   */
  onViewCart?: (p: Product) => void;
}

/** A real link to the product page (so new-tab and copy-link work); plain clicks stay in the app. */
export function ProductLink({
  p,
  a,
  className = "",
  label,
  children,
}: {
  p: Product;
  a: CardActions;
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  const open = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // The card's photo carries the shared name for the move to the product page (hooks.ts runPageTransition; storefront.scss
    // "sf-photo"). Not from a product page: its own main photo already has the name, and two elements may not share it.
    const card = e.currentTarget.closest("article, li, .sf-card, .sf-pre, .sf-hcard, .sf-row, .sf-mini") ?? e.currentTarget;
    const picture = card.querySelector<HTMLElement>(".sf-img");
    if (livelyOn()) {
      // flag "livelyMotion": the same move, with the name always taken off again and nothing named when the photo is off screen
      void runPhotoTransition(
        () => a.onOpen(p),
        () => location.pathname === productPath(p) && !!document.querySelector(".sf-pp__main") && mainPhotoReady(),
        picture,
      );
      return;
    }
    const named = picture && !document.querySelector(".sf-pp__main") ? picture : null;
    if (named) named.style.setProperty("view-transition-name", "sf-photo");
    void runPageTransition(
      () => a.onOpen(p),
      () => location.pathname === productPath(p) && !!document.querySelector(".sf-pp__main") && !named?.isConnected,
    ).then(() => named?.style.removeProperty("view-transition-name"));
  };
  return (
    <a href={productPath(p)} className={`sf-open ${className}`} onClick={open} aria-label={label}>
      {children}
    </a>
  );
}

/** Widths a list card's photo is offered at when `smallPhotos` is on: the browser takes the smallest that is sharp for its card. */
const CARD_PHOTO_WIDTHS = [480, 800];
/** How wide a card in a list is drawn: about half the screen on a phone (two columns), up to about 400 px elsewhere (3 per row, wide pages). */
const CARD_PHOTO_SIZES = "(max-width: 700px) 50vw, 400px";

/** The home page wall's tiles are 76 px on a phone and about 100 px on a wide screen: they only need these small copies. */
const TINY_PHOTO_WIDTHS = [160, 240];
const TINY_PHOTO_SIZES = "(min-width: 901px) 100px, 76px";

/**
 * Props for a product card's photo. With `smallPhotos` on, a Square-hosted photo also gets a srcSet of small copies from the image
 * service; if one fails to load the image drops the srcSet and falls back to the original address once (photo()'s own fallback, so
 * no loop). Off, or for a photo of ours, it is exactly `productPhoto(p, url, 480)`. The square box (.sf-img) keeps the layout still.
 */
function cardPhoto(p: Product, url: string, tiny = false) {
  const base = productPhoto(p, url, tiny ? TINY_PHOTO_WIDTHS[0] : 480);
  if (!isOn("smallPhotos") || !isSquarePhoto(url)) return base;
  return {
    ...base,
    srcSet: (tiny ? TINY_PHOTO_WIDTHS : CARD_PHOTO_WIDTHS).map((w) => `${resized(url, w)} ${w}w`).join(", "),
    sizes: tiny ? TINY_PHOTO_SIZES : CARD_PHOTO_SIZES,
    onError: (e: SyntheticEvent<HTMLImageElement>) => {
      const el = e.currentTarget;
      if (!el.hasAttribute("srcset")) return; // already on the original: stop
      el.removeAttribute("srcset");
      el.removeAttribute("sizes");
      el.src = url;
    },
  };
}

/** Whether this screen's main pointer can hover (a mouse or trackpad), as the stylesheets' `@media (hover: hover)` sees it. */
const HOVER = "(hover: hover)";
function subscribeHover(on: () => void) {
  const query = window.matchMedia?.(HOVER);
  query?.addEventListener("change", on);
  return () => query?.removeEventListener("change", on);
}
const canHover = () => !!window.matchMedia?.(HOVER).matches;

/**
 * The product's first photo. With `hover`, a second photo (if there is one) fades in when a mouse rests on it. Only where a mouse can
 * rest on it: on a touch screen the second photo never shows, so it is not downloaded at all (one photo less per card on phones).
 */
export function ProductImage({
  p,
  className = "",
  label = true,
  hover = false,
  tiny = false,
}: {
  p: Product;
  className?: string;
  label?: boolean;
  hover?: boolean;
  /** A very small tile (the home page wall): a small copy of the photo is fetched, not the card size. */
  tiny?: boolean;
}) {
  const src = p.images[0];
  const mouse = useSyncExternalStore(subscribeHover, canHover);
  const alt = hover && mouse ? p.images[1] : undefined;
  const box = useRef<HTMLDivElement>(null);
  useImageWait(box, src);
  return (
    <div ref={box} className={`sf-img ${src ? "" : "sh-ph"} ${alt ? "has-alt" : ""} ${className}`}>
      {src ? (
        <img {...cardPhoto(p, src, tiny)} alt={photoAlt(p, src)} loading="lazy" />
      ) : (
        <>
          {/* what the photo's alt would have said */}
          <span className="sh-visually-hidden">{p.name}</span>
          {label && (
            <span className="sf-img__ph" aria-hidden>
              [ product image ]
            </span>
          )}
        </>
      )}
      {alt && <img className="sf-img__alt" {...cardPhoto(p, alt)} alt="" loading="lazy" aria-hidden />}
    </div>
  );
}

/** A small corner chip with a real reason to look: a pre-order that closes soon, or a place in this week's ranking. */
function Highlight({ p, inline = false }: { p: Product; inline?: boolean }) {
  const cls = `sf-card__chip ${inline ? "sf-card__chip--inline" : ""}`;
  const closing = normalizeStatus(p.status) === "pre" ? closingLabel(p.orderByDate) : null;
  if (closing)
    return (
      <span className={`${cls} sf-card__chip--closing`}>
        <ShopIcon name="clock" size={12} /> {closing}
      </span>
    );
  if (p.rank && p.rank <= 5 && normalizeStatus(p.status) !== "out")
    return (
      <span className={cls}>
        <ShopIcon name="trend" size={12} /> #{p.rank} this week
      </span>
    );
  return null;
}

function Thumb({ p, size }: { p: Product; size: number }) {
  const src = p.images[0];
  return (
    <div className={`sh-thumb ${src ? "" : "sh-ph sh-ph--sm"}`} style={{ width: size, height: size }}>
      {src && <img {...productPhoto(p, src, size * 2)} alt="" loading="lazy" />}
    </div>
  );
}

/** The product's price, or "Ask for price" when it has none online. */
export function ProductPrice({ p, currency }: { p: Product; currency: Currency }) {
  if (noPrice(p)) return <strong className="sf-price sf-price--ask">Ask for price</strong>;
  return <PriceTag cents={p.priceCents} currency={currency} />;
}

function buttonState(p: Product, a: CardActions): { label: string; cls: string; icon: ShopIconName; onClick: () => void } {
  const s = normalizeStatus(p.status);
  if (s === "out") return { label: "Notify me", cls: "is-out", icon: "bell", onClick: () => a.onNotify(p) };
  if (noPrice(p)) return { label: "Ask us", cls: "is-out", icon: "chat", onClick: () => window.location.assign(askHref(p)) };
  if (a.inCart(p)) return { label: "Added ✓", cls: "is-added", icon: "check", onClick: () => a.onAdd(p) };
  // a pre-order is a place held for a date, so its button shows a calendar, not the cart
  if (s === "pre") return { label: "Pre-order", cls: "", icon: "calendar", onClick: () => a.onAdd(p) };
  return { label: "Add to cart", cls: "", icon: "cartAdd", onClick: () => a.onAdd(p) };
}

/** "Buy now" (like Amazon's): checkout for this one item. Not for sold-out items, or where the page gives no `onBuyNow`. */
function BuyNow({ p, a, inline = false }: { p: Product; a: CardActions; inline?: boolean }) {
  const s = normalizeStatus(p.status);
  if (!a.onBuyNow || s === "out" || noPrice(p)) return null;
  const go = a.onBuyNow;
  return (
    <button
      type="button"
      className={`sf-buy sf-buy--now ${inline ? "sf-buy--inline" : ""}`}
      onClick={() => go(p)}
      aria-label={`Buy ${p.name} now`}
    >
      {s === "pre" ? "Pre-order now" : "Buy now"}
    </button>
  );
}

export interface ProductCardProps {
  p: Product;
  a: CardActions;
  /** `vertical` (default): photo on top, for grids. `horizontal`: photo on the left, for lists such as the wishlist. */
  layout?: "vertical" | "horizontal";
  /** Horizontal only: a small line under the status, e.g. "Added Aug 31, 2026" or the shopper's note. */
  meta?: ReactNode;
  /** Horizontal only: more buttons after the main one (use CardAction), e.g. "Add a note", "Move", share. */
  actions?: ReactNode;
  /** Horizontal only: shows a remove (bin) button at the end instead of the wishlist heart. */
  onRemove?: (p: Product) => void;
  /** Flag "livelyMotion": this card's place among the cards that arrive together (0 for the first), so a list that grows only animates
   *  its new cards and they follow each other from 0 (storefront.scss "lively motion"). */
  enter?: number;
}

/** The inline variable the entrance stagger reads (nothing without `enter`). */
const enterStyle = (enter: number | undefined): CSSProperties | undefined =>
  enter === undefined ? undefined : ({ "--n": enter } as CSSProperties);

export function ProductCard(props: ProductCardProps) {
  return props.layout === "horizontal" ? <HorizontalCard {...props} /> : <VerticalCard p={props.p} a={props.a} enter={props.enter} />;
}

/** A check that draws itself (flag "livelyMotion"): the path has pathLength 1, so the stylesheet moves its dash from 1 to 0. */
export function DrawnCheck({ size }: { size: number }) {
  return (
    <svg
      className="sh-icon sf-add__check"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
    </svg>
  );
}

/** The wishlist heart's two layers (flag "livelyMotion"): the outline, and a red heart that wipes up inside it when the item is saved.
 *  `.sf-heart-fx` is empty on purpose: the hook for the hand-drawn hearts that come on a press (data-just-on on the button). */
function HeartLayers({ size }: { size: number }) {
  return (
    <>
      <ShopIcon name="heart" size={size} />
      <ShopIcon name="heart" size={size} filled className="sf-heart-fill" />
      <span className="sf-heart-fx" aria-hidden />
    </>
  );
}

/**
 * The grid card: the photo, then series and name, then the price with a small round button that adds to the cart. A status line
 * shows only when it says something a shopper must know (a pre-order's dates, sold out): "in stock" is what a shop is expected
 * to be, so those cards stay quiet (storefront.scss hides the line by `data-status`). Once the product is in the cart the button
 * turns green with a tick, and pressing it again shows the cart (where the page gives `onViewCart`).
 */
function VerticalCard({ p, a, enter }: { p: Product; a: CardActions; enter?: number }) {
  const s = normalizeStatus(p.status);
  const meta = STATUS_META[s];
  const off = discountPct(p);
  const btn = buttonState(p, a);
  const wished = a.wished(p);
  const viewCart = btn.cls === "is-added" ? a.onViewCart : undefined;
  const dotLabel = viewCart ? "In your cart. View cart" : btn.label.replace(" ✓", "");
  // flag livelyMotion: the round button's plus turns into a drawn check on a fill that spreads (CSS), and for a moment its name
  // says "Added to cart" (the toast is what is announced); the add itself is exactly what it was
  const lively = isOn("livelyMotion");
  const stacked = lively && (btn.icon === "cartAdd" || btn.icon === "check");
  const added = useFlash();
  const press = () => {
    if (stacked && btn.cls !== "is-added") added.flash();
    (viewCart ? () => viewCart(p) : btn.onClick)();
  };
  return (
    <article className={`sf-card ${s === "out" ? "is-dim" : ""}`} data-status={s} style={enterStyle(enter)}>
      <div className="sf-card__media">
        <ProductLink p={p} a={a} className="sf-card__open" label={p.name}>
          <ProductImage p={p} hover />
        </ProductLink>
        {meta.badge && (
          <span className="sh-badge sf-card__badge" style={{ background: meta.color }}>
            {meta.badge}
          </span>
        )}
        {off > 0 && <span className="sf-card__off">-{off}%</span>}
        <Highlight p={p} />
        <button
          type="button"
          className={`sf-card__wish ${wished ? "is-on" : ""}`}
          onClick={(e) => {
            a.onWish(p);
            if (!wished) markJustOn(e.currentTarget, HEART_ART);
          }}
          aria-pressed={wished}
          aria-label={wished ? `Remove ${p.name} from wishlist` : `Add ${p.name} to wishlist`}
        >
          {lively ? <HeartLayers size={17} /> : <ShopIcon name="heart" size={17} filled={wished} />}
        </button>
      </div>
      <div className="sf-card__body">
        <span className="sf-card__series">{p.series ?? p.category ?? "Spin Hobby"}</span>
        <h3 className="sf-card__name" title={p.name}>
          <ProductLink p={p} a={a}>
            {shortName(p)}
          </ProductLink>
        </h3>
        <div className="sf-card__buyrow">
          <div className="sf-card__price">
            <ProductPrice p={p} currency={a.currency} />
            {off > 0 && <s>{price(p.compareAtCents, a.currency, { code: false })}</s>}
          </div>
          <button
            type="button"
            className={`sf-buy sf-buy--card sf-buy--dot ${btn.cls}`}
            onClick={press}
            title={dotLabel}
            aria-label={
              added.on ? `Added to cart: ${p.name}` : viewCart ? `${p.name} is in your cart. View cart` : `${dotLabel}: ${p.name}`
            }
          >
            {stacked ? (
              <>
                <ShopIcon name={s === "pre" ? "calendar" : "cartAdd"} size={18} className="sf-add__plus" />
                <DrawnCheck size={18} />
              </>
            ) : (
              <ShopIcon name={btn.icon} size={18} />
            )}
          </button>
        </div>
        <span className="sf-card__status" style={{ color: meta.color }}>
          {statusLabel(p)}
        </span>
      </div>
    </article>
  );
}

/**
 * The list card: photo on the left; series, name, status and the page's own `meta` line; the price on the right; the main button,
 * the page's `actions` and the wishlist heart (or remove, with `onRemove`) along the bottom. On a phone the price moves under
 * the name and the buttons wrap.
 */
function HorizontalCard({ p, a, meta, actions, onRemove }: ProductCardProps) {
  const s = normalizeStatus(p.status);
  const status = STATUS_META[s];
  const off = discountPct(p);
  const btn = buttonState(p, a);
  const wished = a.wished(p);
  return (
    <article className={`sf-hcard ${s === "out" ? "is-dim" : ""}`}>
      <div className="sf-hcard__media">
        <ProductLink p={p} a={a} className="sf-card__open" label={p.name}>
          <ProductImage p={p} hover />
        </ProductLink>
        {status.badge && (
          <span className="sh-badge sf-card__badge" style={{ background: status.color }}>
            {status.badge}
          </span>
        )}
        {off > 0 && <span className="sf-card__off">-{off}%</span>}
      </div>
      <div className="sf-hcard__body">
        <div className="sf-hcard__info">
          <span className="sf-card__series">{p.series ?? p.category ?? "Spin Hobby"}</span>
          <h3 className="sf-hcard__name" title={p.name}>
            <ProductLink p={p} a={a}>
              {shortName(p)}
            </ProductLink>
          </h3>
          <span className="sf-hcard__status" style={{ color: status.color }}>
            {statusLabel(p)}
          </span>
          <Highlight p={p} inline />
          {meta && <div className="sf-hcard__meta">{meta}</div>}
        </div>
        <div className="sf-hcard__price">
          <ProductPrice p={p} currency={a.currency} />
          {off > 0 && <s>{price(p.compareAtCents, a.currency, { code: false })}</s>}
        </div>
        <div className="sf-hcard__actions">
          <button type="button" className={`sf-buy sf-buy--inline ${btn.cls}`} onClick={btn.onClick}>
            {btn.label}
          </button>
          <BuyNow p={p} a={a} inline />
          {actions}
          <span className="sf-hcard__end">
            {onRemove ? (
              <CardAction icon label={`Remove ${p.name}`} onClick={() => onRemove(p)}>
                <BinIcon />
              </CardAction>
            ) : (
              <CardAction
                icon
                label={wished ? `Remove ${p.name} from wishlist` : `Add ${p.name} to wishlist`}
                pressed={wished}
                onClick={(e) => {
                  a.onWish(p);
                  if (!wished) markJustOn(e.currentTarget, HEART_ART);
                }}
                className={wished ? "is-wished" : ""}
              >
                {wished ? "♥" : "♡"}
              </CardAction>
            )}
          </span>
        </div>
      </div>
    </article>
  );
}

/**
 * A button for a horizontal card's `actions`: a quiet pill with words ("Add a note", "Move ▾"), or with `icon` a round button
 * holding just an icon (share, remove), where `label` says what it does for screen readers and as a tooltip.
 */
export function CardAction({
  children,
  onClick,
  icon = false,
  label,
  pressed,
  className = "",
}: {
  children: ReactNode;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  icon?: boolean;
  label?: string;
  pressed?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`sf-card-action ${icon ? "sf-card-action--icon" : ""} ${className}`}
      onClick={onClick}
      aria-label={label}
      title={icon ? label : undefined}
      aria-pressed={pressed}
    >
      {children}
    </button>
  );
}

const BinIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5" />
  </svg>
);

export function ProductRow({ p, a, enter }: { p: Product; a: CardActions; enter?: number }) {
  const s = normalizeStatus(p.status);
  const meta = STATUS_META[s];
  const off = discountPct(p);
  const btn = buttonState(p, a);
  return (
    <div className={`sf-row ${s === "out" ? "is-dim" : ""}`} style={enterStyle(enter)}>
      <ProductLink p={p} a={a} label={p.name}>
        <Thumb p={p} size={72} />
      </ProductLink>
      <div className="sf-row__main">
        <div className="sf-row__meta">{[p.series, p.category].filter(Boolean).join(" · ")}</div>
        <div className="sf-row__name">
          <ProductLink p={p} a={a}>
            {shortName(p)}
          </ProductLink>
        </div>
        <div className="sf-row__status" style={{ color: meta.color }}>
          {meta.badge ? `${meta.badge} · ` : ""}
          {statusLabel(p)}
        </div>
      </div>
      <div className="sf-row__price">
        <ProductPrice p={p} currency={a.currency} />
        {off > 0 && <s>{price(p.compareAtCents, a.currency, { code: false })}</s>}
      </div>
      <button type="button" className={`sf-buy sf-buy--inline ${btn.cls}`} onClick={btn.onClick}>
        {btn.label}
      </button>
      <BuyNow p={p} a={a} inline />
      <button
        type="button"
        className={`sf-row__wish ${a.wished(p) ? "is-on" : ""}`}
        onClick={(e) => {
          a.onWish(p);
          if (!a.wished(p)) markJustOn(e.currentTarget, HEART_ART);
        }}
        aria-pressed={a.wished(p)}
        aria-label="Toggle wishlist"
      >
        {a.wished(p) ? "♥" : "♡"}
      </button>
    </div>
  );
}

/** The series above the short name on a small card (flag "smallCardSeries"). No line at all for a product without a series. */
export function SmallSeries({ p }: { p: Product }) {
  const series = p.series?.trim();
  if (!series || !isOn("smallCardSeries")) return null;
  return <span className="sf-card__series">{series}</span>;
}

export function PreorderCard({ p, a }: { p: Product; a: CardActions }) {
  return (
    <article className="sf-pre">
      {/* no label of its own: the photo's alt names it, together with the words on the badges */}
      <ProductLink p={p} a={a} className="sf-pre__media">
        <ProductImage p={p} hover />
        <span className="sh-badge sf-card__badge" style={{ background: "var(--blue)" }}>
          PRE-ORDER
        </span>
        <Highlight p={p} />
      </ProductLink>
      <div className="sf-pre__body">
        <SmallSeries p={p} />
        <ProductLink p={p} a={a} className="sf-pre__name">
          {shortName(p)}
        </ProductLink>
        <ProductPrice p={p} currency={a.currency} />
        {discountPct(p) > 0 && <s className="sf-muted">{price(p.compareAtCents, a.currency, { code: false })}</s>}
        <span className="sf-muted">Release {monthLabel(p.releaseMonth)}</span>
        {p.orderByDate && <span className="sf-pre__by">Order by {dayLabel(p.orderByDate)}</span>}
      </div>
    </article>
  );
}

export function MiniRow({ p, a, rank, quickAdd }: { p: Product; a: CardActions; rank?: number; quickAdd?: boolean }) {
  const s = normalizeStatus(p.status);
  // the gold deepened with the text colour, as in StatusBadge: plain gold is unreadable on a white panel
  const rankColor = rank === 1 ? "color-mix(in srgb, var(--gold) 45%, var(--text))" : rank && rank <= 3 ? "var(--blue)" : "var(--muted)";
  const added = a.inCart(p);
  return (
    <div className="sf-mini">
      {rank !== undefined && (
        <span className="sf-mini__rank" style={{ color: rankColor }}>
          {rank}
        </span>
      )}
      <ProductLink p={p} a={a} label={p.name}>
        <Thumb p={p} size={48} />
      </ProductLink>
      <div className="sf-mini__main">
        <SmallSeries p={p} />
        <ProductLink p={p} a={a} className="sf-mini__name">
          {shortName(p)}
        </ProductLink>
        <div className="sf-mini__status" style={{ color: STATUS_META[s].color }}>
          {statusShort(p)}
        </div>
      </div>
      {quickAdd && s !== "out" && !noPrice(p) ? (
        <button
          type="button"
          className={`sf-mini__add ${added ? "is-added" : ""}`}
          onClick={() => (added && a.onViewCart ? a.onViewCart(p) : a.onAdd(p))}
          // begins with the price, the words on the button, so voice control finds it
          aria-label={`${price(p.priceCents, a.currency)}. ${
            added ? `${p.name} is in your cart${a.onViewCart ? ". View cart" : ""}` : `Add ${p.name} to cart`
          }`}
        >
          {price(p.priceCents, a.currency)}
          <span className="sf-mini__dot">
            <ShopIcon name={added ? "check" : "cartAdd"} size={15} />
          </span>
        </button>
      ) : (
        <span className="sf-mini__price">{noPrice(p) ? "Ask for price" : price(p.priceCents, a.currency)}</span>
      )}
    </div>
  );
}

/** A shopper-facing price with its currency in smaller type: "$55.00 CAD", or "≈ $40.15 USD" (an estimate; checkout is in CAD). */
export function PriceTag({ cents, currency, roll = false }: { cents: number; currency: Currency; roll?: boolean }) {
  const p = priceParts(cents, currency);
  return (
    <strong
      className="sf-price"
      title={p.approx ? "An estimate in US dollars. You're charged in Canadian dollars at checkout." : "Canadian dollars"}
    >
      {p.approx && "≈ "}
      {roll ? <RollNumber value={p.amount} live /> : p.amount} <span className="sf-price__code">{p.code}</span>
    </strong>
  );
}
