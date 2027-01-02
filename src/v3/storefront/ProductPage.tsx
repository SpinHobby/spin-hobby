import { AskToFind } from "../../components/shop/AskToFind";
import { ShopIcon } from "../../components/shop/Icons";
import { track } from "../../lib/analytics";
import { isOn } from "../../features";
import { ProductPointsLine } from "../rewards/ProductPointsLine";
import { HolidayNotice } from "../HolidayNotice";
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import type { CategoryTree } from "../categoryTree";
import {
  arrivalLabel,
  dayLabel,
  discountPct,
  handlingLabel,
  price,
  monthLabel,
  normalizeStatus,
  STATUS_META,
  statusLabel,
  storeFormat,
  type Currency,
} from "../format";
import { useAuth } from "../hooks";
import { HEART_ART } from "../mascots";
import { markJustOn, useFlash, useImageWait, usePresence, useSlidingIndicator, type ToastInput } from "../../components/hooks";
import { DrawnCheck } from "../../components/shop/ProductCards";
import { pageHeading } from "../../components/shop/productName";
import { SITE_URL, useDocumentHead } from "../seo";
import { itemCondition } from "../../seo/condition.js";
import { shopWhen } from "../../shopTime";
import { conditionRows, showsActualBox } from "../productConditions";
import { SHOP_TRANSIT } from "../shopTransit";
import { freeShippingLabel, offersFreeShipping } from "../storeConfig";
import type { Product, ProductPage as ProductList } from "../types";
import { livelyCalm } from "./motion";
import { productPath, productQuery, purchaseCap, type CartLine } from "./data";
import { ProductCard, type CardActions, PriceTag } from "./ProductViews";
import { askHref, noPrice } from "../../components/shop/priceOnRequest";
import {
  isCutout,
  productPhoto,
  frameOf,
  framedPhoto,
  defaultFrame,
  dragFrame,
  canDrag,
  usePhotoFit,
  frameScale,
  photoAlt,
  photoSources,
  type PhotoFrame,
} from "../photo";
import { addedToast, closingLabel, shippingGap } from "./nudges";
import { breadcrumbJsonLd, categoryPath, seriesPath } from "./landing";
import { RecentlyViewed } from "./RecentlyViewed";
import { relatedPicks, relatedSearches } from "./relatedPicks";
import { SoldSimilar } from "./SoldSimilar";
import { ReachRow } from "./ReachRow";
import { ShippingEstimate } from "./ShippingEstimate";
import { TrustLine } from "./TrustLine";
import { ProductHeading } from "./ProductHeading";
import { useKeptItem } from "./keptItem";
import { Lightbox } from "./Lightbox";
import { rememberViewed } from "./recentData";
import { RatingLine, Reviews } from "./Reviews";
import { useReviews, type ReviewSummary } from "./reviewData";
import { BoughtTogether, FollowBox } from "./Suggestions";
import { BOTTOM_ROOM_EVENT } from "./bottomRoom";

// a product's 3D viewer (flag product3d) is fetched when a shopper opens it, not with every page
const ModelDialog = lazy(() => import("./ModelDialog").then((m) => ({ default: m.ModelDialog })));

/** The item's condition by the build's rule (src/seo/condition.js), from what staff chose, its name, category (and the category's path) and description. */
const conditionOf = (p: Product, categoryPathText: string | null) => itemCondition({ ...p, categoryPath: categoryPathText });

// Keep in sync with productJsonLd() in scripts/generate-seo.mjs.
function productJsonLd(p: Product, categoryPathText: string | null, reviews?: ReviewSummary) {
  const availability =
    normalizeStatus(p.status) === "out"
      ? "https://schema.org/OutOfStock"
      : normalizeStatus(p.status) === "pre"
        ? "https://schema.org/PreOrder"
        : "https://schema.org/InStock";
  // a JAN code is a 13-digit EAN barcode: Google matches it to the same product elsewhere (GTIN)
  const gtin = p.janCode && /^\d{13}$/.test(p.janCode) ? p.janCode : null;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    image: p.images,
    ...(p.description ? { description: p.description } : {}),
    sku: p.id,
    ...(gtin ? { gtin13: gtin } : {}),
    ...(p.manufacturer ? { brand: { "@type": "Brand", name: p.manufacturer } } : {}),
    ...(p.category ? { category: p.category } : {}),
    // star ratings in search results (approved reviews from verified buyers; the static SEO pages leave this out)
    ...(reviews?.count && reviews.average != null
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: reviews.average, reviewCount: reviews.count } }
      : {}),
    // no online price (stored as 0, "Ask for price"): nothing is offered at a price
    ...(!noPrice(p)
      ? {
          offers: {
            "@type": "Offer",
            priceCurrency: p.currency,
            price: (p.priceCents / 100).toFixed(2),
            availability,
            // the prebuilt page's Product block says the same: a used, open-box or damaged piece is never told to Google as new
            itemCondition: conditionOf(p, categoryPathText).schema,
            url: `${SITE_URL}${productPath(p)}`,
            seller: { "@type": "Organization", name: "Spin Hobby" },
            shippingDetails: shippingJsonLd(p),
            hasMerchantReturnPolicy: RETURN_POLICY,
          },
        }
      : {}),
  };
}

/** Standard shipping to Canada and the US, as Google Shopping asks for it: free over the threshold, the shop's rate below. */
function shippingJsonLd(p: Product) {
  const free = offersFreeShipping() && p.priceCents >= storeFormat.freeShippingThresholdCents;
  const days = (min: number, max: number) => ({ "@type": "QuantitativeValue", minValue: min, maxValue: max, unitCode: "DAY" });
  return {
    "@type": "OfferShippingDetails",
    shippingRate: {
      "@type": "MonetaryAmount",
      value: free ? "0.00" : (storeFormat.shippingStandardCents / 100).toFixed(2),
      currency: "CAD",
    },
    shippingDestination: [
      { "@type": "DefinedRegion", addressCountry: "CA" },
      { "@type": "DefinedRegion", addressCountry: "US" },
    ],
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: days(storeFormat.handlingDaysMin, storeFormat.handlingDaysMax),
      transitTime: days(STANDARD_TRANSIT.min, STANDARD_TRANSIT.max),
    },
  };
}

/** Business days in the post with standard shipping (the "arrives around" line uses the same numbers). */
const STANDARD_TRANSIT = SHOP_TRANSIT.standard;
const EXPRESS_TRANSIT = SHOP_TRANSIT.express;

/**
 * Section 6 of the Terms: no change-of-mind returns; a defective or damaged item is replaced or refunded when reported within
 * 14 days. Google's word for that is "returns not permitted" (defects are a warranty matter, not a return).
 */
const RETURN_POLICY = {
  "@type": "MerchantReturnPolicy",
  applicableCountry: ["CA", "US"],
  returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
  merchantReturnLink: `${SITE_URL}/support#returns`,
};

/** "Buy Rem 1/7 Scale Figure (Re:Zero) at Spin Hobby…": the description Google shows when the product has none of its own. */
// Keep in sync with productDescription() in scripts/generate-seo.mjs: a piece that is not new never gets the new-stock line.
function productDescription(p: Product, categoryPathText: string | null) {
  if (p.description) return p.description.replace(/\s+/g, " ").slice(0, 160);
  const condition = conditionOf(p, categoryPathText);
  if (!condition.isNew)
    return `${p.name}${p.series ? ` (${p.series})` : ""} at Spin Hobby: ${condition.label.toLowerCase()}, not new. The photos show its condition. Ships across Canada & the US.`;
  return `Buy ${p.name}${p.series ? ` (${p.series})` : ""} at Spin Hobby: authentic, officially licensed anime merch, shipped across Canada & the US.`;
}

/** The same product, whatever the case of the id: links carry it in lower case, Square's ids are upper case. */
const sameId = (x: Product | null | undefined, id: string) => !!x && x.id.toLowerCase() === id.toLowerCase();

/** Full product page at /product/<id>: gallery, buy box, details and "You may also like". */
export function ProductPage({
  id,
  initial,
  a,
  tree,
  cartQty,
  cartSubtotal,
  cartLines,
  onAddQty,
  onBuyNow,
  onViewCart,
  onCategory,
  onHome,
  onToast,
}: {
  id: string;
  initial: Product | null;
  a: CardActions;
  tree: CategoryTree;
  cartQty: (variationId: string) => number;
  cartSubtotal: number;
  cartLines: CartLine[];
  onAddQty: (p: Product, qty: number) => void;
  onBuyNow: (p: Product, qty: number) => void;
  onViewCart: () => void;
  onCategory: (categoryId: string) => void;
  onHome: () => void;
  onToast: (message: ToastInput) => void;
}) {
  // Show what the card already knew straight away, then fill in description, JAN code and fresh stock. A product opened
  // before shows its saved answer at once and is still asked for again (data.ts productQuery): stock and price must be current.
  const loaded = useQuery(productQuery(id));
  const fromCard = sameId(initial, id) ? initial : null;
  // the API leaves `model` out when a model is hidden or removed, and `kept` when nothing is, so the fresh answer's (or none) always wins
  const asSold = useMemo<Product | null>(
    () => (loaded.data ? { ...(fromCard ?? {}), ...loaded.data, model: loaded.data.model, kept: loaded.data.kept } : fromCard),
    [fromCard, loaded.data],
  );
  // the piece the shop keeps for this very shopper is on sale to them (keptItem.ts)
  const { product: p, until: keptUntil, asking } = useKeptItem(asSold);
  const failed = loaded.isError && !loaded.data;
  // only "not found" means the product isn't there; any other failure (the server busy or out of reach) says nothing about it
  const gone = failed && (loaded.error as { status?: number }).status === 404;

  // one anonymous "product viewed" per product opened (src/lib/analytics.ts)
  const viewedId = p?.id;
  const reviews = useReviews(p?.id);
  useEffect(() => {
    if (!viewedId) return;
    track("product_view", viewedId);
    rememberViewed(viewedId); // "Recently viewed", kept in this browser only
  }, [viewedId]);

  // "You may also like" (relatedPicks.ts). Waits for the full product: the card a shopper came from has no maker or line.
  const { data: related = null } = useQuery({
    queryKey: ["products", "related", id.toLowerCase(), p?.series, p?.character, p?.productLine, p?.manufacturer, p?.categoryId],
    enabled: !!p && !loaded.isPending,
    staleTime: 60_000,
    queryFn: async () => {
      if (!p) return [];
      const found = await Promise.all(
        relatedSearches(p).map(async ({ tie, params }) => ({
          tie,
          // only what can be bought; 13 so that 12 are left when the product itself comes back
          items: await api<ProductList>(
            `/products?${new URLSearchParams({ limit: "13", sort: "featured", status: "in,low,pre", ...params })}`,
          )
            .then((r) => (r.closeMatches ? [] : r.items)) // a typo away from a maker's name is another maker
            .catch(() => [] as Product[]),
        })),
      );
      return relatedPicks(p, found);
    },
  });

  // The product's own link (lower-case id and the name slug) once the product is known, whatever address it was opened from.
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (!p) return;
    const path = productPath(p);
    if (location.pathname !== path) navigate(path + location.search + location.hash, { replace: true, state: location.state });
  }, [p, location.pathname, location.search, location.hash, location.state, navigate]);

  const crumbTrail =
    p?.categoryId && tree.byId.has(p.categoryId)
      ? tree
          .path(p.categoryId)
          .map((name, i, all) => ({ name, path: categoryPath(tree, ancestorId(tree, p.categoryId!, all.length - 1 - i)) }))
      : [];
  // "Figures › Scale Figures", as the feed's categoryPath that the build reads the condition from
  const categoryPathText = p?.categoryId && tree.byId.has(p.categoryId) ? tree.path(p.categoryId).join(" › ") : null;
  useDocumentHead({
    title: p ? `${p.name} | Spin Hobby Canada` : "Spin Hobby",
    description: p
      ? productDescription(p, categoryPathText)
      : "Authentic anime figures, plushies and goods, shipped across Canada and the US.",
    path: p ? productPath(p) : location.pathname,
    image: p?.images[0] ?? null,
    jsonLd: p
      ? [productJsonLd(p, categoryPathText, reviews?.summary), breadcrumbJsonLd([...crumbTrail, { name: p.name, path: productPath(p) }])]
      : null,
    // a product that isn't there (removed, or a wrong link) is this site's 404: kept out of search results
    noindex: gone && !p,
  });

  if (gone && !p) {
    return (
      <div className="sf-pp sf-pp--missing">
        <h1 className="sh-display">This product isn't available</h1>
        <p className="sf-muted">It may have sold out and been removed, or the link is wrong.</p>
        <button type="button" className="sh-btn" onClick={onHome}>
          Back to the shop
        </button>
      </div>
    );
  }
  if (failed && !p) {
    return (
      <div className="sf-pp sf-pp--missing">
        <h1 className="sh-display">We couldn't load this product</h1>
        <p className="sf-muted">This is a problem on our side, not with the item. Try again in a moment.</p>
        <button type="button" className="sh-btn" onClick={() => void loaded.refetch()} disabled={loaded.isFetching}>
          {loaded.isFetching ? "Loading…" : "Try again"}
        </button>
        <button type="button" className="sh-btn sh-btn--ghost" onClick={onHome}>
          Back to the shop
        </button>
      </div>
    );
  }
  // never "sold out" for a moment to the shopper it is kept for
  if (!p || (asking && p.kept)) return <ProductSkeleton />;

  const crumbs =
    p.categoryId && tree.byId.has(p.categoryId)
      ? [...tree.path(p.categoryId).map((name, i, all) => ({ name, id: ancestorId(tree, p.categoryId!, all.length - 1 - i) }))]
      : [];

  return (
    <div className="sf-pp">
      <nav className="sf-crumbs" aria-label="Breadcrumb">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onHome();
          }}
        >
          Shop
        </a>
        {crumbs.map((c) => (
          <span key={c.id}>
            <span aria-hidden>›</span>
            <Link to={categoryPath(tree, c.id)}>{c.name}</Link>
          </span>
        ))}
        <span>
          <span aria-hidden>›</span>
          <span aria-current="page">{p.name}</span>
        </span>
      </nav>

      <div className="sf-pp__top">
        <Gallery p={p} />
        <BuyBox
          key={p.id}
          p={p}
          a={a}
          inCartQty={cartQty(p.variationId)}
          cartSubtotal={cartSubtotal}
          onAddQty={onAddQty}
          onBuyNow={onBuyNow}
          onViewCart={onViewCart}
          onToast={onToast}
          onCategory={p.categoryId && tree.byId.has(p.categoryId) ? () => onCategory(p.categoryId!) : undefined}
          reviews={reviews?.summary}
          keptUntil={keptUntil}
        />
      </div>

      {isOn("reachRow") && (
        <ReachRow
          p={p}
          lines={cartLines}
          subtotal={cartSubtotal}
          currency={a.currency}
          onAdd={(x) => {
            onAddQty(x, 1);
            onToast(
              addedToast(
                `${x.name} added to cart`,
                cartSubtotal,
                cartSubtotal + x.priceCents,
                a.currency,
                onViewCart,
                `${x.name} is on your shelf.`,
              ),
            );
          }}
        />
      )}

      <BoughtTogether
        p={p}
        currency={a.currency}
        onAddAll={(items) => {
          for (const x of items) onAddQty(x, 1);
          onToast(`${items.length} items added to cart`);
        }}
      />

      <Details p={p} currency={a.currency} />

      {/* news by email (Suggestions.tsx): below the details, so the buy box stays about buying (off on the live site: features.ts) */}
      {isOn("preorderFollow") && <FollowSection p={p} />}

      <Reviews itemId={p.id} list={reviews} />

      {/* nothing related: no section, rather than unrelated products */}
      {related?.length !== 0 && (
        <section className="sf-pp__related" aria-labelledby="related-title">
          <div className="sf-section-head">
            <h2 id="related-title" className="sh-display">
              You may also like
            </h2>
          </div>
          <div className="sf-pp__related-row">
            {related
              ? related.map((r) => <ProductCard key={r.id} p={r} a={a} />)
              : Array.from({ length: 4 }, (_, i) => <div key={i} className="sh-skeleton sf-pp__related-skel" />)}
          </div>
        </section>
      )}

      <RecentlyViewed a={a} exclude={p.id} className="sf-pp__recent" />
    </div>
  );
}

/** The id of the ancestor `up` levels above `id` (0 = itself). */
function ancestorId(tree: CategoryTree, id: string, up: number) {
  let at = id;
  for (let i = 0; i < up; i++) at = tree.byId.get(at)?.parentId ?? at;
  return at;
}

// ---------------------------------------------------------------- gallery
/**
 * One big product photo. A photo with more picture than its square shows (a tall figure: it starts at the face) can be dragged to see
 * the rest, with a mouse or a finger; a plain click or tap still enlarges it. On phones a sideways swipe still moves between photos.
 */
export function Slide({ p, src, n, active, onOpen }: { p: Product; src: string; n: number; active: boolean; onOpen: () => void }) {
  const cutout = isCutout(p, src);
  const fit = usePhotoFit(cutout ? null : src);
  const saved = frameOf(p, src);
  const [moved, setMoved] = useState<PhotoFrame | null>(null);
  const frame = moved ?? saved ?? defaultFrame(fit);
  const drag = useRef<{ x: number; y: number; start: PhotoFrame; far: boolean } | null>(null);
  const can = fit ? canDrag(fit, frame.zoom) : { x: false, y: false };
  const pannable = can.x || can.y;
  // framed as the shopper left it: a larger copy that arrives later (a bigger window, a slow connection) keeps the photo where it was dragged
  const base = framedPhoto(src, 1000, cutout, moved ?? saved, p.id);
  // how wide the square is on this screen: the photo is fetched big enough for it, its zoom and the screen's pixel density (spin-hobby#110)
  const [shown, setShown] = useState<number | null>(null);
  const measure = useRef<ResizeObserver | null>(null);
  // flag "livelyMotion": the photo fades in from a soft blur when it has to be fetched (hooks.ts useImageWait)
  const box = useRef<HTMLButtonElement | null>(null);
  useImageWait(box, src, { main: true });
  const watch = useCallback((el: HTMLButtonElement | null) => {
    box.current = el;
    measure.current?.disconnect();
    measure.current = null;
    if (!el) return;
    setShown(el.clientWidth || null);
    measure.current = new ResizeObserver(() => setShown(el.clientWidth || null));
    measure.current.observe(el);
  }, []);
  return (
    <button
      ref={watch}
      type="button"
      className={`sf-pp__slide ${active ? "is-active" : ""} ${pannable ? "is-pannable" : ""}`}
      // fingers: drag along the way the photo has more to show; the other way still scrolls the page or swipes photos
      style={pannable ? { touchAction: can.y && !can.x ? "pan-x" : can.x && !can.y ? "pan-y" : "none" } : undefined}
      onPointerDown={(e) => {
        if (!pannable || (e.pointerType === "mouse" && e.button !== 0)) return;
        drag.current = { x: e.clientX, y: e.clientY, start: frame, far: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.far && Math.hypot(dx, dy) < 5) return;
        if (!d.far) e.currentTarget.setPointerCapture(e.pointerId);
        d.far = true;
        setMoved(dragFrame(fit, d.start, dx, dy, e.currentTarget.clientWidth || 1));
      }}
      onPointerUp={() => {
        // a drag ends here; the click that follows it must not open the enlarged photo
        if (drag.current?.far) setTimeout(() => (drag.current = null));
        else drag.current = null;
      }}
      onPointerCancel={() => (drag.current = null)}
      onClick={() => {
        if (drag.current?.far) return;
        onOpen();
      }}
      aria-label={`Enlarge photo ${n + 1}`}
    >
      <img
        {...base}
        {...photoSources(src, shown ?? "min(100vw, 760px)", frameScale(fit, frame))}
        // the big photo of a cut-out stays the plain picture over its background, not the blended copy the cards show (photo.ts photo)
        ref={cutout ? undefined : base.ref}
        alt={photoAlt(p, src, n === 0 ? p.name : `${p.name}, photo ${n + 1}`)}
        loading={n === 0 ? "eager" : "lazy"}
        // the first photo is what a shopper waits for: ahead of other pictures and scripts (phones also get it from a preload in the
        // page's head, scripts/generate-seo.mjs)
        fetchPriority={n === 0 ? "high" : undefined}
        draggable={false}
      />
    </button>
  );
}

export function Gallery({ p }: { p: Product }) {
  const images = p.images;
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => setI(0), [p.id]);
  // flag livelyMotion: the photo fades in only after the shopper changed it (never as the page opens); the chosen thumb's ring is one
  // marker that slides
  const lively = isOn("livelyMotion");
  const [swappedFor, setSwappedFor] = useState<string | null>(null);
  const marker = useSlidingIndicator<HTMLDivElement>(`${p.id}|${i}|${images.length}`, "y", false, lively);
  // its 3D model: a button over the photos opens it full screen (features.ts product3d); the photos and their count are left as they are
  const model = isOn("product3d") ? p.model : undefined;
  const [turning, setTurning] = useState(false);
  const turn = model && (
    <>
      <button type="button" className="sf-pp__3d" aria-haspopup="dialog" onClick={() => setTurning(true)}>
        <b>3D</b>
        <small>Turn it round</small>
      </button>
      {turning && (
        <Suspense fallback={null}>
          <ModelDialog model={model} name={p.name} onClose={() => setTurning(false)} />
        </Suspense>
      )}
    </>
  );
  const go = (n: number) => {
    setSwappedFor(p.id);
    setI((n + images.length) % images.length);
  };

  // Phones swipe a scroll-snap strip; keep the dots in step with it.
  const onScroll = () => {
    // turning the phone moves the strip under the full photo: the photo being looked at stays
    if (zoom && isOn("fullPhoto")) return;
    const el = stripRef.current;
    if (el) setI(Math.round(el.scrollLeft / el.clientWidth));
  };
  const jump = (n: number) => {
    setSwappedFor(p.id);
    setI(n);
    const el = stripRef.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollTo({ left: n * el.clientWidth, behavior: "smooth" });
  };

  const closeZoom = () => {
    setZoom(false);
    // the phone's strip of photos comes back at the one last looked at
    const el = stripRef.current;
    if (isOn("fullPhoto") && el) el.scrollTo({ left: i * el.clientWidth, behavior: "instant" });
  };

  const s = normalizeStatus(p.status);
  const meta = STATUS_META[s];
  const off = discountPct(p);
  // the hint says "drag" when the photo showing has more to see
  const shownFit = usePhotoFit(images[i] && !isCutout(p, images[i]) ? images[i] : null);
  const shownCan = shownFit ? canDrag(shownFit, frameOf(p, images[i])?.zoom ?? 1) : null;
  const canPanAny = !!shownCan && (shownCan.x || shownCan.y);

  if (!images.length) {
    return (
      <div className="sf-pp__gallery">
        <div className="sf-pp__main sh-ph">
          <span className="sf-img__ph" aria-hidden>
            [ product image ]
          </span>
          {meta.badge && (
            <span className="sh-badge sf-card__badge" style={{ background: meta.color }}>
              {meta.badge}
            </span>
          )}
          {turn}
        </div>
      </div>
    );
  }

  return (
    <div className="sf-pp__gallery">
      {images.length > 1 && (
        <div
          className="sf-pp__thumbs"
          role="tablist"
          aria-label="Photos"
          ref={lively ? marker.ref : undefined}
          data-pill={lively && marker.style.opacity === 1 ? "on" : undefined}
        >
          {lively && <span className={`ui-ind sf-pp__ind ${marker.ready ? "is-ready" : ""}`} style={marker.style} aria-hidden />}
          {images.map((src, n) => (
            <button
              key={src + n}
              type="button"
              role="tab"
              aria-selected={n === i}
              data-on={n === i}
              className={n === i ? "is-active" : ""}
              onClick={() => jump(n)}
              aria-label={`Photo ${n + 1}`}
            >
              <img {...productPhoto(p, src, 160)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      <div className="sf-pp__stage">
        <div className="sf-pp__main" ref={stripRef} onScroll={onScroll} data-swap={swappedFor === p.id ? "" : undefined}>
          {images.map((src, n) => (
            <Slide
              key={src + n}
              p={p}
              src={src}
              n={n}
              active={n === i}
              onOpen={() => {
                setI(n);
                setZoom(true);
              }}
            />
          ))}
        </div>
        {meta.badge && (
          <span className="sh-badge sf-card__badge" style={{ background: meta.color }}>
            {meta.badge}
          </span>
        )}
        {off > 0 && <span className="sf-card__off">-{off}%</span>}
        {images.length > 1 && (
          <>
            <button
              type="button"
              className="sf-pp__arrow sf-pp__arrow--prev"
              onClick={() => jump((i - 1 + images.length) % images.length)}
              aria-label="Previous photo"
            >
              ‹
            </button>
            <button
              type="button"
              className="sf-pp__arrow sf-pp__arrow--next"
              onClick={() => jump((i + 1) % images.length)}
              aria-label="Next photo"
            >
              ›
            </button>
            <div className="sf-pp__dots" aria-hidden>
              {images.map((_, n) => (
                <span key={n} className={n === i ? "is-active" : ""} />
              ))}
            </div>
          </>
        )}
        {isOn("fullPhoto") ? (
          <>
            {canPanAny && (
              <span className="sf-pp__zoomhint sf-pp__zoomhint--drag" aria-hidden>
                Drag to see more
              </span>
            )}
            <button type="button" className="sf-pp__full" aria-haspopup="dialog" onClick={() => setZoom(true)}>
              <ShopIcon name="expand" />
              Full photo
            </button>
          </>
        ) : (
          <span className="sf-pp__zoomhint" aria-hidden>
            {canPanAny ? "Drag to see more · click to enlarge" : "⤢ Click to enlarge"}
          </span>
        )}
        {turn}
      </div>
      {isOn("productCondition") && showsActualBox(p) && (
        <p className="sf-pp__boxproof">
          <ShopIcon name="box" size={18} />
          Photos show the actual sealed box you will receive
        </p>
      )}
      {zoom && (
        <Lightbox
          images={images}
          cutouts={p.cutouts}
          alts={p.alts}
          productId={p.id}
          index={i}
          name={p.name}
          onIndex={go}
          onClose={closeZoom}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- buy box
/** True while focus is in the buy row or the phone buy bar, which both go when the last unit is added. */
const onAddButton = () => !!document.activeElement?.closest(".sf-pp__buyrow, .sf-pp__sticky");

export function BuyBox({
  p,
  a,
  inCartQty,
  cartSubtotal,
  onAddQty,
  onBuyNow,
  onViewCart,
  onToast,
  onCategory,
  reviews,
  keptUntil = null,
}: {
  p: Product;
  a: CardActions;
  inCartQty: number;
  cartSubtotal: number;
  onAddQty: (p: Product, qty: number) => void;
  onBuyNow: (p: Product, qty: number) => void;
  onViewCart: () => void;
  onToast: (message: ToastInput) => void;
  onCategory?: () => void;
  reviews?: ReviewSummary;
  /** Until when the shop keeps one for this shopper, who asked for it. */
  keptUntil?: string | null;
}) {
  const [qty, setQty] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  // flag livelyMotion: after an add that used up the last unit the buy row stays about 1.3 s with the button saying Added (the quantity
  // it was added with is kept here), then it cross-fades into the "In your cart" box. `zone` = the box sits where the row was.
  const [hold, setHold] = useState<number | null>(null);
  const [zone, setZone] = useState(false);
  const [buyVisible, setBuyVisible] = useState(true);
  const buyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setQty(1);
    setJustAdded(false);
    setHold(null);
    setZone(false);
  }, [p.id]);

  // Phones get a sticky "Add to cart" bar once the main button scrolls out of view. Flag stickyBuyBar: also while the button is still
  // below the first screen (on a phone it usually is, under the photos), not only once it has been scrolled past. A button peeking into
  // the bottom band the bar takes (about 80 px) counts as out of view: the bar would cover it.
  useEffect(() => {
    const el = buyRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const early = isOn("stickyBuyBar");
    const io = new IntersectionObserver(
      ([entry]) => setBuyVisible(entry.isIntersecting || (!early && entry.boundingClientRect.top > 0)),
      early ? { rootMargin: "0px 0px -80px 0px" } : undefined,
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const s = normalizeStatus(p.status);
  const meta = STATUS_META[s];
  const off = discountPct(p);
  const room = Math.max(0, purchaseCap(p) - inCartQty);
  // the phone buy bar slides away when the main button is back in view (flag livelyMotion); the real state decides, the bar only lingers
  const holding = hold !== null;
  const stickyLayer = usePresence(!buyVisible && s !== "out" && (room > 0 || holding) && !noPrice(p), 200);
  // flag stickyBuyBar: while the bar is up, the room it takes at the bottom is given to the page (--sf-bottom-room), so the floating
  // music player keeps clear of it (ShopPlaylist.tsx); the assistant's button already moves up (storefront.scss)
  const stickyRef = useRef<HTMLDivElement>(null);
  const barUp = stickyLayer.mounted && isOn("stickyBuyBar");
  useEffect(() => {
    const el = stickyRef.current;
    if (!barUp || !el) return;
    const root = document.documentElement;
    const tell = () => {
      root.style.setProperty("--sf-bottom-room", `${el.offsetHeight}px`);
      window.dispatchEvent(new Event(BOTTOM_ROOM_EVENT));
    };
    tell();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(tell) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty("--sf-bottom-room");
      window.dispatchEvent(new Event(BOTTOM_ROOM_EVENT));
    };
  }, [barUp]);
  const rowLayer = usePresence(room > 0 || holding, 200);
  // the amount shown stays as it was while the row fades out after the hold
  const lastHeld = useRef(1);
  if (hold !== null) lastHeld.current = hold;
  const n = holding ? hold : room === 0 && rowLayer.mounted ? lastHeld.current : Math.max(1, Math.min(qty, room));
  // keyboard users: if focus sat on an Add button when the row goes (at once, or when the hold ends), it moves to the box that takes over
  const boxRef = useRef<HTMLDivElement>(null);
  const focusBox = useRef(false);
  // the hold ends by a timer, and at once when the cart does not hold the whole amount (the add did not go through, or it was removed)
  useEffect(() => {
    if (hold === null) return;
    if (room > 0) {
      setHold(null);
      return;
    }
    const t = window.setTimeout(() => {
      focusBox.current = onAddButton();
      setHold(null);
    }, 1300);
    return () => window.clearTimeout(t);
  }, [hold, room]);
  const wished = a.wished(p);
  // the stock line under the price (and in the phone buy bar)
  const keptForOther = isOn("foundItemHolds") && !!p.kept;
  const stockText = keptForOther
    ? "Not available right now"
    : isOn("trustLine") && (s === "in" || s === "low")
      ? p.stockCount === 1
        ? "Single piece"
        : p.stockCount
          ? "Several in stock"
          : "In stock"
      : statusLabel(p);
  const buyLabel = s === "pre" ? "Pre-order" : "Add to cart";
  const closing = s === "pre" ? closingLabel(p.orderByDate, 14) : null;
  // Free shipping, made personal: does this cart (with this item, if not already in it) ship free, and if not, how far off is it?
  const gapWith = shippingGap(cartSubtotal + (justAdded || room === 0 ? 0 : p.priceCents * n));

  // the trust line replaces the "Ships in" and "100% authentic" rows, but only where it is shown
  const trustShown = isOn("trustLine") && s !== "out" && !noPrice(p);
  // when it arrives, for in-stock items with a price: under the price, or beside the trust line under the buy buttons when that is shown.
  // The same transit days checkout shows for the shop's Standard and Express shipping (SHOP_TRANSIT), plus handling.
  const arrival = (s === "in" || s === "low") && !noPrice(p) && (
    <p className={`sf-pp__arrival${trustShown ? " sf-pp__arrival--under" : ""}`}>
      Order today, arrives around <b>{arrivalLabel(STANDARD_TRANSIT.min, STANDARD_TRANSIT.max)}</b> in Canada (express:{" "}
      <b>{arrivalLabel(EXPRESS_TRANSIT.min, EXPRESS_TRANSIT.max)}</b>).
    </p>
  );
  // flag livelyMotion: for a moment the button says "Added" (same width: both words sit in one grid cell) and a polite note says so
  const lively = isOn("livelyMotion");
  const added = useFlash();
  const swap = (text: string) => (
    <>
      <span className="sf-swap__a">{text}</span>
      <span className="sf-swap__b" aria-hidden>
        <DrawnCheck size={16} /> Added
      </span>
    </>
  );
  const add = () => {
    if (holding) return; // the row is only showing Added; nothing can be pressed twice
    const lastUnit = room - n <= 0;
    focusBox.current = lastUnit && !livelyCalm() && onAddButton(); // with the hold, this is settled when it ends
    onAddQty(p, n);
    setJustAdded(true);
    setQty(1);
    if (lastUnit && livelyCalm()) {
      setHold(n);
      setZone(true);
    }
    const what = `${n > 1 ? `${n} × ` : ""}${p.name}`;
    onToast(
      addedToast(
        `${what} added to cart`,
        cartSubtotal,
        cartSubtotal + p.priceCents * n,
        a.currency,
        onViewCart,
        s === "pre" ? `Pre-order: ${what} is on your shelf.` : `${what} is on your shelf.`,
      ),
    );
  };
  const share = async () => {
    const url = window.location.origin + productPath(p);
    try {
      if (navigator.share) {
        await navigator.share({ title: p.name, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      onToast("Link copied");
    } catch {
      /* dismissed */
    }
  };

  const buyRow = (
    <div className="sf-pp__buyrow" data-state={rowLayer.closing ? "closing" : undefined} inert={rowLayer.closing || undefined}>
      <div className="sf-pp__qty" role="group" aria-label="Quantity" inert={holding || undefined}>
        <button type="button" onClick={() => setQty(Math.max(1, n - 1))} disabled={n <= 1} aria-label="Decrease quantity">
          −
        </button>
        <span aria-live="polite">{n}</span>
        <button type="button" onClick={() => setQty(Math.min(room, n + 1))} disabled={n >= room} aria-label="Increase quantity">
          +
        </button>
      </div>
      <button
        type="button"
        className={`sf-buy sf-pp__cta ${lively ? "sf-swap" : ""}`}
        data-added={added.on || undefined}
        aria-label={added.on ? "Added to cart" : undefined}
        aria-disabled={holding || undefined}
        onClick={() => {
          add();
          added.flash();
        }}
      >
        {lively ? (
          swap(`${buyLabel} · ${price(p.priceCents * n, a.currency)}`)
        ) : (
          <>
            {buyLabel} · {price(p.priceCents * n, a.currency)}
          </>
        )}
      </button>
      <button type="button" className="sf-buy sf-buy--now sf-pp__now" inert={holding || undefined} onClick={() => onBuyNow(p, n)}>
        {s === "pre" ? "Pre-order now" : "Buy now"}
      </button>
    </div>
  );
  const boxInZone = justAdded && zone && room === 0 && !holding;
  // the box is there and the row with the Add button is not, in either layout
  const boxTakesOver = justAdded && room === 0 && !holding;
  useEffect(() => {
    if (!boxTakesOver || !focusBox.current) return;
    focusBox.current = false;
    boxRef.current?.focus({ preventScroll: true });
  }, [boxTakesOver]);
  const addedBox = (
    <div ref={boxRef} tabIndex={-1} className={`sf-pp__added${zone ? " sf-pp__added--in" : ""}`} role="status">
      <span>
        ✓ In your cart{inCartQty > 1 ? ` (${inCartQty})` : ""}
        {room === 0 ? " · that's the limit" : ""}
      </span>
      <span className="sf-pp__added-links">
        <button type="button" className="sf-link" onClick={onViewCart}>
          View cart
        </button>
        <a className="sh-btn sf-pp__checkout" href="/checkout">
          Checkout →
        </a>
      </span>
    </div>
  );

  return (
    <div className="sf-pp__buy">
      {isOn("productHeading") ? (
        <ProductHeading p={p} />
      ) : (
        <>
          <div className="sf-pp__eyebrow">
            {p.series && (
              <Link className="sf-link" to={seriesPath(p.series)}>
                {p.series}
              </Link>
            )}
            {p.category &&
              (onCategory ? (
                <button type="button" className="sf-link" onClick={onCategory}>
                  {p.category}
                </button>
              ) : (
                <span>{p.category}</span>
              ))}
          </div>
          <h1 className="sh-display sf-pp__name">{p.name}</h1>
        </>
      )}
      <RatingLine summary={reviews} />
      {p.janCode && <div className="sf-pp__sku">JAN {p.janCode}</div>}

      <div className="sf-pp__pricebox">
        <div className="sf-pp__price">
          {noPrice(p) ? (
            <strong className="sf-price sf-price--ask">Ask for price</strong>
          ) : (
            <PriceTag cents={p.priceCents} currency={a.currency} />
          )}
          {off > 0 && !noPrice(p) && <s>{price(p.compareAtCents, a.currency, { code: false })}</s>}
          {off > 0 && <span className="sf-pp__off">Save {off}%</span>}
        </div>
        <div
          className={`sf-pp__status${isOn("trustLine") && (s === "in" || s === "low") && p.stockCount === 1 ? " sf-pp__status--single" : ""}`}
          style={{ color: meta.color }}
        >
          <span className="sf-dot" style={{ background: meta.color }} />
          {stockText}
        </div>
      </div>

      {isOn("rewards") && <ProductPointsLine productId={p.id} />}

      {!trustShown && arrival}
      {(s === "in" || s === "low") && !noPrice(p) && isOn("holidayNotice") && <HolidayNotice where="product" />}

      {s === "pre" && (
        <div className="sf-pp__notice sf-pp__notice--pre">
          <div className="sf-pp__pre-dates">
            {p.releaseMonth && (
              <div>
                <span>Expected release</span>
                <b>{monthLabel(p.releaseMonth)}</b>
              </div>
            )}
            {p.orderByDate && (
              <div>
                <span>Order by</span>
                <b>{dayLabel(p.orderByDate)}</b>
              </div>
            )}
          </div>
          {closing && (
            <div className="sf-pp__closing">
              <ShopIcon name="clock" size={15} /> {closing}. Pre-orders close on the order-by date and may not reopen.
            </div>
          )}
          <p>Charged now, shipped the day it arrives. The maker sets the release date and it can move.</p>
        </div>
      )}

      {keptUntil && s !== "out" && (
        <div className="sf-pp__notice" role="status">
          <p>
            <b>Kept for you until {shopWhen(keptUntil)}.</b> You asked us to find this one. Check out in this tab before then. If you come
            back later, open the link in our email again.
          </p>
        </div>
      )}

      <div ref={buyRef}>
        {s !== "out" && noPrice(p) ? (
          <div className="sf-pp__notice">
            <p>
              <b>No online price yet.</b> {isOn("contactForm") ? "Write to us" : "Email us"} and we'll tell you the price and hold it for
              you.
            </p>
            <a className="sf-buy sf-pp__cta sf-center" href={askHref(p)}>
              Ask for the price
            </a>
          </div>
        ) : s === "out" ? (
          <div className="sf-pp__notice">
            <p>
              {keptForOther ? (
                <>
                  <b>Kept for a shopper who asked for it.</b> Get an email if it comes back.
                </>
              ) : (
                <>
                  <b>Sold out.</b> Get an email the moment it's restocked.
                </>
              )}
            </p>
            <button type="button" className="sf-buy sf-pp__cta" onClick={() => a.onNotify(p)}>
              Notify me when it's back
            </button>
            {isOn("soldSimilar") && <SoldSimilar p={p} a={a} />}
            <AskToFind product={p} className="sf-pp__ask" />
          </div>
        ) : room === 0 && !justAdded && !rowLayer.mounted ? (
          <div className="sf-pp__notice">
            You already have the most you can buy ({inCartQty}) in your cart.{" "}
            <button type="button" className="sf-link" onClick={onViewCart}>
              View cart
            </button>
          </div>
        ) : lively ? (
          // flag on: the row and, after the hold, the "In your cart" box share one cell so one fades out while the other rises in
          <div className="sf-pp__swapzone">
            {rowLayer.mounted && buyRow}
            {boxInZone && addedBox}
          </div>
        ) : room === 0 ? null : (
          buyRow
        )}
      </div>

      {trustShown && arrival}
      {trustShown && <TrustLine preorder={s === "pre"} />}

      {justAdded && !(zone && room === 0) && addedBox}

      <div className="sf-pp__secondary">
        <button
          type="button"
          className={`sf-pp__ghost ${wished ? "is-on" : ""}`}
          onClick={(e) => {
            a.onWish(p);
            if (!wished) markJustOn(e.currentTarget, HEART_ART);
          }}
          aria-pressed={wished}
        >
          <span className="sf-red">
            {lively ? (
              <>
                <ShopIcon name="heart" size={16} />
                <ShopIcon name="heart" size={16} filled className="sf-heart-fill" />
                <span className="sf-heart-fx" aria-hidden />
              </>
            ) : (
              <ShopIcon name="heart" size={16} filled={wished} />
            )}
          </span>{" "}
          {wished ? "In your wishlist" : "Add to wishlist"}
        </button>
        <button type="button" className="sf-pp__ghost" onClick={share}>
          ↗ Share
        </button>
      </div>

      <ul className="sf-pp__perks">
        <li className={offersFreeShipping() && gapWith === 0 ? "is-good" : ""}>
          <ShopIcon name="truck" size={20} />
          <div>
            {!offersFreeShipping() ? (
              <>
                <b>Tracked shipping</b>
                <span>Across Canada & the US</span>
              </>
            ) : gapWith === 0 ? (
              <>
                <b>{justAdded || room === 0 ? "Your order ships free" : "This order ships free"}</b>
                <span>
                  {justAdded || room === 0 ? "Your cart is" : "With this item, your cart is"} over {freeShippingLabel()}: tracked, across
                  Canada & the US
                </span>
              </>
            ) : (
              <>
                <b>Free shipping over {freeShippingLabel()}</b>
                <span>
                  {cartSubtotal > 0 || justAdded
                    ? `${price(gapWith, a.currency)} to go${justAdded || room === 0 ? "" : " with this item"}`
                    : "Tracked, across Canada & the US"}
                </span>
              </>
            )}
          </div>
        </li>
        {!trustShown && (
          <li>
            <ShopIcon name="box" size={20} />
            <div>
              <b>{s === "pre" ? "Ships on release" : `Ships in ${handlingLabel()}`}</b>
              <span>Carefully packed for collectors</span>
            </div>
          </li>
        )}
        {/* the promise a collector checks for before buying from a shop they do not know yet (the trust line says it when that is on) */}
        {!trustShown && (
          <li>
            <ShopIcon name="genuine" size={20} />
            <div>
              <b>100% authentic</b>
              <span>Officially licensed. No bootlegs, ever.</span>
            </div>
          </li>
        )}
      </ul>

      {isOn("shippingEstimate") && s !== "out" && !noPrice(p) && (
        <ShippingEstimate
          label={`Estimate shipping for ${n === 1 ? "this item" : `${n} of this item`}`}
          items={[{ variationId: p.variationId, quantity: n }]}
          currency={a.currency}
          besideCart={cartSubtotal > 0}
        />
      )}

      {stickyLayer.mounted && (
        <div
          ref={stickyRef}
          className="sf-pp__sticky"
          aria-hidden={buyVisible}
          data-state={stickyLayer.closing ? "closing" : undefined}
          inert={stickyLayer.closing || undefined}
        >
          <div>
            <b>{p.name}</b>
            <span>
              {price(p.priceCents, a.currency)}
              {isOn("stickyBuyBar") && (
                <small className="sf-pp__sticky-stock" style={{ color: meta.color }}>
                  {stockText}
                </small>
              )}
            </span>
          </div>
          <button
            type="button"
            className={`sf-buy ${lively ? "sf-swap" : ""}`}
            data-added={added.on || undefined}
            aria-label={added.on ? "Added to cart" : undefined}
            aria-disabled={holding || undefined}
            onClick={() => {
              add();
              added.flash();
            }}
          >
            {lively ? swap(buyLabel) : buyLabel}
          </button>
        </div>
      )}
    </div>
  );
}

/** The follow box's email: the account's, else the one typed at checkout before. */
function FollowSection({ p }: { p: Product }) {
  const auth = useAuth();
  return <FollowBox p={p} email={auth.email ?? savedCheckoutEmail()} />;
}

/** The email this browser last typed at checkout (Checkout.tsx keeps it), or null. */
function savedCheckoutEmail(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem("spinhobby-checkout-email") ?? "null");
    return typeof v === "string" && v.includes("@") ? v : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- details
export function Details({ p, currency }: { p: Product; currency: Currency }) {
  const rows: [string, string][] = [
    // the breadcrumb cuts a long name short, so a shortened heading leaves the whole of it here
    ["Full name", isOn("productHeading") && pageHeading(p) !== p.name ? p.name : ""],
    ["Series", p.series ?? ""],
    ["Character", p.character ?? ""],
    ["Version", isOn("productHeading") ? (p.version ?? "") : ""],
    ["Maker", p.manufacturer ?? ""],
    ["Product line", p.productLine ?? ""],
    ["Type", p.productType ?? ""],
    ...(isOn("productCondition") ? conditionRows(p) : []),
    ["Category", p.category ?? ""],
    ["Release", p.releaseMonth ? monthLabel(p.releaseMonth) : ""],
    ["Order by", normalizeStatus(p.status) === "pre" && p.orderByDate ? dayLabel(p.orderByDate) : ""],
    ["JAN code", p.janCode ?? ""],
    ["Limit", p.maxPerCustomer ? `${p.maxPerCustomer} per customer` : ""],
    // the price is already beside the button; only the USD estimate needs spelling out here
    ["Price", currency === "USD" ? `${price(p.priceCents, currency)} (estimate; you're charged ${price(p.priceCents)})` : ""],
  ];
  const shown = rows.filter(([, v]) => v);
  return (
    <section className="sf-pp__details" aria-labelledby="about-title">
      <div className="sf-pp__desc">
        <h2 id="about-title" className="sh-display">
          About this item
        </h2>
        {p.description ? (
          <p>{p.description}</p>
        ) : (
          <p className="sf-muted">
            No description yet. {isOn("contactForm") ? "Write to us" : "Email us"} if you'd like more photos or details.
          </p>
        )}
      </div>
      <dl className="sf-pp__specs">
        {shown.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ProductSkeleton() {
  return (
    <div className="sf-pp" aria-busy="true">
      <div className="sh-skeleton" style={{ height: 14, width: 220 }} />
      <div className="sf-pp__top">
        <div className="sh-skeleton" style={{ aspectRatio: "1", borderRadius: 18 }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="sh-skeleton" style={{ height: 14, width: 120 }} />
          <div className="sh-skeleton" style={{ height: 34, width: "80%" }} />
          <div className="sh-skeleton" style={{ height: 28, width: 160 }} />
          <div className="sh-skeleton" style={{ height: 52 }} />
        </div>
      </div>
    </div>
  );
}
