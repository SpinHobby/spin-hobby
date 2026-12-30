import { useEffect, useRef, useState } from "react";
import { normalizeStatus, priceParts, statusShort, type Currency } from "../../v3/format";
import { focusPhoto, focusStyle, photoAlt, type PhotoFrame } from "../../v3/photo";
import { productPath } from "../../v3/storefront/data";
import { isOn } from "../../features";
import { versionOf } from "../../lib/experiments";
import { backdropOf, type BannerAd } from "./adRules";
import { noPrice } from "./priceOnRequest";
import { useSwipe } from "./useSwipe";
import type { Product } from "../../v3/types";

const MASCOT = "/assets/transparent%20mascot%20chibi%20rotated.png";
/** How long one ad stays before the next comes in by itself. */
const STAY_MS = 7000;
/** How long the old pictures take to leave (keep in step with `sf-ad-out` in shop.scss). */
const LEAVE_MS = 320;

const lessMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The price on a product's picture; a sold one says so instead, and one with no online price says nothing. */
function TilePrice({ p, currency }: { p: Product; currency: Currency }) {
  if (normalizeStatus(p.status) === "out") return <span className="sf-ads__price">{statusShort(p)}</span>;
  if (noPrice(p)) return null;
  const { approx, amount, code } = priceParts(p.priceCents, currency);
  return (
    <span className="sf-ads__price">
      {approx && "≈"}
      {amount} <span className="sf-price__code">{code}</span>
    </span>
  );
}

/** An ad's own photo, framed on the point the owner marked (its middle without one). */
export function BannerPhoto({ url, focus }: { url: string; focus?: PhotoFrame | null }) {
  return (
    <span className="sf-hero__photo">
      <img src={url} alt="" style={focus ? focusStyle(focus) : undefined} />
    </span>
  );
}

/** The pictures behind one ad. `leaving` is the ad being replaced: it plays its way out, then is removed. */
function Backdrop({ ad, currency, leaving = false }: { ad: BannerAd; currency: Currency; leaving?: boolean }) {
  const back = backdropOf(ad);
  const prices = isOn("productsHero");
  return (
    <div className={`sf-ads__back ${leaving ? "is-leaving" : ""}`} aria-hidden={leaving || undefined}>
      {back.kind === "photo" && <BannerPhoto url={back.url} focus={back.focus} />}
      {back.kind === "mascot" && (
        <>
          <div className="sf-hero__sun" />
          <img className="sf-hero__mascot" src={MASCOT} alt="Spin Hobby mascot" />
        </>
      )}
      {back.kind === "products" && (
        <div className="sf-ads__tiles" data-count={back.products.length} data-prices={prices || undefined}>
          {back.products.map((p, i) => (
            <a
              key={p.id}
              className="sf-ads__tile"
              href={productPath(p)}
              title={p.name}
              tabIndex={leaving ? -1 : undefined}
              style={{ "--i": i } as React.CSSProperties}
            >
              <img {...focusPhoto(p, p.images[0], 480)} alt={photoAlt(p, p.images[0])} />
              {prices && (
                <>
                  {/* the space keeps the name and the price apart when the link is read out */} <TilePrice p={p} currency={currency} />
                </>
              )}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The home page banner: between one and ten ads a shopper can switch between (arrows, dots). Each ad has its own pictures behind it:
 * product photos, one photo, or the mascot. On a switch the old pictures leave, the new ones arrive one after another, then the words.
 * With the flag "productsHero" on each product photo carries its price.
 * It moves on by itself slowly, waits while pointed at or focused, and does neither when the device asks for less motion.
 * With the flag "livelyMotion" on it goes through the ads once (every ad is seen), then rests on the first; it also waits while a finger
 * is on it, while it is off screen and while the tab is hidden. The dots and arrows stay as the manual control.
 * On a touch screen a sideways swipe changes the ad too (flag "livelyMotion", or "cloverTheme", whose phone layout has no arrows).
 * A Pause button (the first control, WCAG 2.2.2) stops it for good; Play starts it again. A change it makes by itself is not read out
 * (the words are a live region only once the shopper is choosing ads by hand).
 * In version b of the banner traffic test it never moves by itself, so it has no Pause button.
 */
export function BannerAds({ ads, heading, currency }: { ads: BannerAd[]; heading?: string; currency: Currency }) {
  const [index, setIndex] = useState(0);
  const [leaving, setLeaving] = useState<BannerAd | null>(null);
  const [autoplay, setAutoplay] = useState(true);
  const [held, setHeld] = useState(false);
  const lively = isOn("livelyMotion");
  const still = versionOf("banner_rotation") === "b";
  // lively: what is holding it still (a pointer, a finger, keyboard focus), whether it is on screen, whether the tab is showing
  const holds = useRef({ pointer: false, touch: false, focus: false });
  const hold = (kind: "pointer" | "touch" | "focus", on: boolean) => {
    holds.current[kind] = on;
    setHeld(holds.current.pointer || holds.current.touch || holds.current.focus);
  };
  const [onScreen, setOnScreen] = useState(true);
  const [tabShown, setTabShown] = useState(() => typeof document === "undefined" || !document.hidden);
  const root = useRef<HTMLDivElement>(null);
  const steps = useRef(0); // automatic moves made so far: a full round, then rest
  const count = ads.length;
  const hasAds = count > 0;
  const at = Math.min(index, count - 1);
  const atRef = useRef(at);
  atRef.current = at;

  const go = (to: number, byHand = false) => {
    const next = ((to % count) + count) % count;
    if (byHand) setAutoplay(false);
    if (next === atRef.current) return;
    if (!lessMotion()) setLeaving(ads[atRef.current] ?? null);
    setIndex(next);
  };
  const goRef = useRef(go);
  goRef.current = go;

  useEffect(() => {
    if (!lively) return;
    const el = root.current;
    const io = el && typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting)) : null;
    if (el) io?.observe(el);
    const seen = () => setTabShown(!document.hidden);
    document.addEventListener("visibilitychange", seen);
    return () => {
      io?.disconnect();
      document.removeEventListener("visibilitychange", seen);
    };
  }, [lively, hasAds]);

  // a different set of ads starts its round again
  useEffect(() => {
    steps.current = 0;
  }, [count]);

  useEffect(() => {
    if (still || !autoplay || held || count < 2 || lessMotion()) return;
    if (lively && (!onScreen || !tabShown || steps.current >= count)) return;
    const timer = window.setTimeout(() => {
      steps.current += 1;
      goRef.current(atRef.current + 1);
    }, STAY_MS);
    return () => window.clearTimeout(timer);
  }, [still, autoplay, held, count, at, lively, onScreen, tabShown]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  const swipe = useSwipe((step) => go(at + step, true));

  const ad = ads[at];
  if (!ad) return null;
  const button = ad.button_text?.trim();
  // the Pause / Play control exists only where it can move by itself
  const canMove = count > 1 && !still && !lessMotion();
  const swipes = count > 1 && (lively || isOn("cloverTheme"));

  return (
    <div
      ref={root}
      className="sf-hero__banner sf-ads"
      data-back={backdropOf(ad).kind}
      data-swipe={swipes || undefined}
      onMouseEnter={() => (lively ? undefined : setHeld(true))}
      onMouseLeave={() => (lively ? undefined : setHeld(false))}
      onFocus={() => (lively ? hold("focus", true) : setHeld(true))}
      onBlur={() => (lively ? hold("focus", false) : setHeld(false))}
      onPointerEnter={(e) => lively && e.pointerType !== "touch" && hold("pointer", true)}
      onPointerLeave={(e) => lively && e.pointerType !== "touch" && hold("pointer", false)}
      onPointerDown={(e) => {
        if (swipes) swipe.onPointerDown(e);
        if (lively && e.pointerType === "touch") hold("touch", true);
      }}
      onPointerUp={(e) => {
        if (swipes) swipe.onPointerUp(e);
        if (lively && e.pointerType === "touch") hold("touch", false);
      }}
      onPointerCancel={(e) => {
        swipe.onPointerCancel();
        if (lively && e.pointerType === "touch") hold("touch", false);
      }}
      onClickCapture={swipe.onClickCapture}
      role="group"
      aria-roledescription="carousel"
      aria-label="Announcements"
    >
      {leaving && leaving.id !== ad.id && <Backdrop key={`out-${leaving.id}`} ad={leaving} currency={currency} leaving />}
      <Backdrop key={ad.id} ad={ad} currency={currency} />
      {/* no button: the whole ad is the link, under the pictures and the controls */}
      {ad.link_url && !button && <a className="sf-ads__cover" href={ad.link_url} aria-label={ad.headline} />}
      {/* silent only while it may move by itself; hover or focus (held) makes it live before any press, so a change by hand is read */}
      <div className="sf-hero__copy" aria-live={autoplay && canMove && !held ? "off" : "polite"}>
        {/* the page's one h1: what the shop is, for people and search engines; the ad's headline changes */}
        {heading && <h1 className="sf-hero__eyebrow">{heading}</h1>}
        <div key={ad.id} className="sf-hero__text">
          {ad.label?.trim() && <span className="sf-ads__label">{ad.label.trim()}</span>}
          <h2 className="sh-display">{ad.headline}</h2>
          {ad.subheading && <p>{ad.subheading}</p>}
          {button && ad.link_url && (
            <a className="sh-btn sf-ads__button" href={ad.link_url}>
              {button}
            </a>
          )}
        </div>
        {count > 1 && (
          <div className="sf-ads__nav">
            {canMove && (
              <button
                type="button"
                className="sf-ads__arrow sf-ads__pause"
                aria-label={autoplay ? "Pause announcements" : "Play announcements"}
                onClick={() => setAutoplay((on) => !on)}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                  {autoplay ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2.5 1v10l8.5-5z" />}
                </svg>
              </button>
            )}
            <button type="button" className="sf-ads__arrow" aria-label="Previous announcement" onClick={() => go(at - 1, true)}>
              ‹
            </button>
            <div className="sf-hero__dots" role="group" aria-label="Choose an announcement">
              {ads.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  aria-current={i === at || undefined}
                  aria-label={`Announcement ${i + 1} of ${count}: ${s.headline}`}
                  className={i === at ? "is-active" : ""}
                  onClick={() => go(i, true)}
                />
              ))}
            </div>
            <button type="button" className="sf-ads__arrow" aria-label="Next announcement" onClick={() => go(at + 1, true)}>
              ›
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
