import { FormEvent, lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { refusedAddress } from "../email/refusal";
import { greetingName, paymentLabel, price, storeFormat, type Currency } from "../format";
import { useEscape } from "../hooks";
import { livelyOn, prefersReducedMotion, useLineFocus, useModalFocus, usePresence } from "../../components/hooks";
import type { AppUser, Product } from "../types";
import { lineCap, type CartLine } from "./data";
import { productPhoto, framedPhoto } from "../photo";
import { PriceTag } from "./ProductViews";
import { useShippingPicks } from "./shippingPicks";
import { ShippingEstimate } from "./ShippingEstimate";
import { isOn } from "../../features";
import { MASCOTS } from "../mascots";
import { ShipCheer } from "./MascotMoments";
import { ShopIcon } from "../../components/shop/Icons";
import { RollNumber } from "../../components/RollNumber";
import { DrawnCheck } from "../../components/shop/ProductCards";
import { HolidayNotice } from "../HolidayNotice";

// the sign-in form is not in the first page's code: it is fetched once the page is idle for a signed-out shopper, or when a pointer
// or focus reaches the account button (AccountMenu)
let signIn: typeof import("../SignIn") | undefined;
const loadSignIn = () => import("../SignIn").then((m) => (signIn = m));
const LazySignInPanel = lazy(() => loadSignIn().then((m) => ({ default: m.SignInPanel })));
const preloadSignIn = () => void loadSignIn().catch(() => undefined);

/** The menu's sign-in form: drawn at once when its code has arrived (a lazy component would still wait a beat on its first draw). */
function SignInArea() {
  // chosen once per opening, so the form is never swapped (and what was typed lost) when the code arrives while it is open
  const [loaded] = useState(() => signIn);
  if (loaded) return <loaded.SignInPanel compact allowSignup />;
  return (
    <Suspense fallback={null}>
      <LazySignInPanel compact allowSignup />
    </Suspense>
  );
}

export function CartDrawer({
  lines,
  subtotal,
  currency,
  onQty,
  onAdd,
  onOpen,
  onClose,
  closing = false,
  freshIds = [],
  unlocked = false,
  onUnlockedPlayed,
}: {
  lines: CartLine[];
  subtotal: number;
  currency: Currency;
  onQty: (variationId: string, qty: number) => void;
  onAdd: (p: Product) => void;
  onOpen: (p: Product) => void;
  onClose: () => void;
  /** The drawer was closed a moment ago and is only finishing its exit picture (flag livelyMotion): inert, out of the accessibility tree. */
  closing?: boolean;
  /** Flag livelyMotion: the lines that came in since the drawer was last seen (only they rise). */
  freshIds?: string[];
  /** Flag livelyMotion: the subtotal crossed the free-shipping line upward and the drawer has not played it yet. */
  unlocked?: boolean;
  onUnlockedPlayed?: () => void;
}) {
  // a modal while open: focus in, Tab kept inside, the page behind inert, focus back to the opener (or the header's cart button) on close
  const panel = useRef<HTMLElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  useModalFocus(panel, {
    open: !closing,
    onClose,
    keep: [backdrop],
    fallback: () => document.querySelector<HTMLElement>(".sf-cart-btn"),
  });
  const takingOut = useLineFocus(
    ".sf-cart-line",
    lines.map((l) => l.variationId),
    () => panel.current?.querySelector<HTMLElement>(".sf-cart-empty button"),
  );
  const threshold = storeFormat.freeShippingThresholdCents;
  const remaining = Math.max(threshold - subtotal, 0);
  const progress = threshold ? Math.min(subtotal / threshold, 1) : 1;
  const picks = useShippingPicks(lines, remaining);

  // actionMotion: the bar fills from 0 when the drawer opens and from its old value when the cart changes (the width transition is in
  // storefront.scss); the meter gives one soft pulse when free shipping is reached while the drawer is open. Reduced motion: it jumps.
  const motion = isOn("actionMotion") && !prefersReducedMotion();
  const [shown, setShown] = useState(motion ? 0 : progress);
  useEffect(() => {
    if (!motion) return setShown(progress);
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(progress)));
    return () => cancelAnimationFrame(id);
  }, [progress, motion]);
  const [reached, setReached] = useState(false);
  const wasBelow = useRef(remaining > 0);
  useEffect(() => {
    const below = remaining > 0;
    let t: number | undefined;
    if (motion && wasBelow.current && !below && threshold) {
      setReached(true);
      t = window.setTimeout(() => setReached(false), 800);
    } else if (below) setReached(false);
    wasBelow.current = below;
    return () => window.clearTimeout(t);
  }, [remaining, motion, threshold]);
  // flag livelyMotion: the free-shipping moment plays once per upward crossing (`unlocked` comes from the storefront, which sees the
  // crossing even while the drawer is shut) and is marked for 1.4 s, then the mark is taken off
  const [just, setJust] = useState(false);
  useEffect(() => {
    if (!unlocked) return;
    if (livelyOn() && !closing) setJust(true);
    onUnlockedPlayed?.();
  }, [unlocked, closing, onUnlockedPlayed]);
  useEffect(() => {
    if (!just) return;
    const t = window.setTimeout(() => setJust(false), 1400);
    return () => window.clearTimeout(t);
  }, [just]);
  // D1: she cheers over the bar's right end for 1.4 s, fades for the exit time, then is taken out of the page; the timers outlive the
  // `just` mark (which ends at the same moment) and are cleared when the drawer goes
  const [cheer, setCheer] = useState<null | "in" | "out">(null);
  const cheerTimers = useRef<number[]>([]);
  useEffect(() => {
    if (!just || !livelyOn()) return;
    cheerTimers.current.forEach((t) => window.clearTimeout(t));
    setCheer("in");
    cheerTimers.current = [window.setTimeout(() => setCheer("out"), 1400), window.setTimeout(() => setCheer(null), 1700)];
  }, [just]);
  useEffect(() => () => cheerTimers.current.forEach((t) => window.clearTimeout(t)), []);
  const lively = isOn("livelyMotion");
  return (
    <>
      <div
        ref={backdrop}
        className="sh-overlay sf-cart-overlay"
        data-state={closing ? "closing" : undefined}
        inert={closing || undefined}
        onClick={onClose}
      />
      <aside
        ref={panel}
        className="sh-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Cart"
        data-state={closing ? "closing" : undefined}
        inert={closing || undefined}
        aria-hidden={closing || undefined}
      >
        <div className="sh-drawer__head">
          <span>
            Your cart <span className="sf-muted sf-drawer-count">· {lines.reduce((s, l) => s + l.quantity, 0)}</span>
          </span>
          <button type="button" className="sh-icon-btn" onClick={onClose} aria-label="Close cart">
            ×
          </button>
        </div>
        {lines.length === 0 ? (
          <div className="sh-drawer__body sf-cart-empty">
            <img src={MASCOTS.clover} alt="" />
            <strong>Your cart is empty</strong>
            <span>New figures, plushies and goods land every week.</span>
            <button type="button" className="sh-btn" onClick={onClose}>
              Keep shopping
            </button>
          </div>
        ) : (
          <>
            <div className="sh-drawer__body">
              {threshold > 0 && (
                <div
                  className={["sf-ship-meter", remaining > 0 ? "" : "is-done", reached ? "is-reached" : ""].filter(Boolean).join(" ")}
                  data-reached={just ? "just" : undefined}
                >
                  {lively ? (
                    // both sentences sit in one grid cell, so swapping them (a fade) never moves anything
                    <span className="sf-ship-meter__text">
                      <span className="sf-ship-meter__a" aria-hidden={remaining <= 0 || undefined}>
                        Add{" "}
                        <b>
                          <RollNumber value={price(remaining, currency)} />
                        </b>{" "}
                        for free shipping
                      </span>
                      <span className="sf-ship-meter__b" aria-hidden={remaining > 0 || undefined}>
                        <DrawnCheck size={15} /> <b>You've unlocked free shipping</b>
                      </span>
                    </span>
                  ) : (
                    <span>
                      {remaining > 0 ? (
                        <>
                          Add <b>{price(remaining, currency)}</b> for free shipping
                        </>
                      ) : (
                        <b>You've unlocked free shipping</b>
                      )}
                    </span>
                  )}
                  <div className="sf-ship-meter__bar">
                    <i style={{ width: `${(isOn("actionMotion") ? shown : progress) * 100}%` }} />
                  </div>
                  {cheer && <ShipCheer leaving={cheer === "out"} />}
                </div>
              )}
              {isOn("holidayNotice") && lines.every((l) => !l.isPreorder) && <HolidayNotice where="cart" />}
              {lines.map((l) => (
                <div className="sf-cart-line" key={l.variationId} data-fresh={freshIds.includes(l.variationId) || undefined}>
                  <div className={`sh-thumb ${l.imageUrl ? "" : "sh-ph sh-ph--sm"}`} style={{ width: 56, height: 56 }}>
                    {l.imageUrl && <img {...framedPhoto(l.imageUrl, 112, !!l.imageCutout, l.imageFrame, l.itemId)} alt="" />}
                  </div>
                  <div className="sf-cart-line__main">
                    <div className="sf-cart-line__name">{l.name}</div>
                    {l.isPreorder && <span className="sf-cart-line__pre">Pre-order</span>}
                    <div className="sf-stepper" aria-label={`Quantity for ${l.name}`}>
                      <button
                        type="button"
                        onClick={() => {
                          if (l.quantity <= 1) takingOut(l.variationId);
                          onQty(l.variationId, l.quantity - 1);
                        }}
                        aria-label="Decrease"
                      >
                        −
                      </button>
                      <span>{l.quantity}</span>
                      <button
                        type="button"
                        onClick={() => onQty(l.variationId, l.quantity + 1)}
                        aria-label="Increase"
                        disabled={l.quantity >= lineCap(l)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <PriceTag cents={l.unitPriceCents * l.quantity} currency={currency} />
                </div>
              ))}
              {isOn("shippingEstimate") && <ShippingEstimate items={lines} currency={currency} />}
              {picks.length > 0 && (
                <section className="sf-picks" aria-labelledby="picks-title">
                  <div id="picks-title" className="sf-picks__title">
                    {remaining <= 0
                      ? "Often bought with these"
                      : picks[0].priceCents >= remaining
                        ? "Add one for free shipping"
                        : "Popular add-ons"}
                  </div>
                  {picks.map((p) => (
                    <div key={p.id} className="sf-pick">
                      <button type="button" className="sf-pick__open" onClick={() => onOpen(p)} aria-label={`View ${p.name}`}>
                        <span className={`sh-thumb ${p.images[0] ? "" : "sh-ph sh-ph--sm"}`} style={{ width: 44, height: 44 }}>
                          {p.images[0] && <img {...productPhoto(p, p.images[0], 88)} alt="" />}
                        </span>
                        <span className="sf-pick__name">{p.name}</span>
                      </button>
                      <button
                        type="button"
                        className="sf-pick__add"
                        onClick={() => onAdd(p)}
                        aria-label={`+ ${price(p.priceCents, currency)}: add ${p.name} to cart`}
                      >
                        + {price(p.priceCents, currency)}
                      </button>
                    </div>
                  ))}
                </section>
              )}
            </div>
            <div className="sf-cart-foot">
              <div className="sf-cart-foot__row">
                <span>Subtotal</span>
                <PriceTag cents={subtotal} currency={currency} roll />
              </div>
              <span className="sf-muted">
                {currency === "USD"
                  ? `USD prices are estimates: you're charged ${price(subtotal)} in Canadian dollars, plus shipping and taxes at checkout.`
                  : "Shipping and taxes are calculated at checkout."}
              </span>
              <a href="/checkout" className="sh-btn sf-cart-foot__cta sf-center">
                <ShopIcon name="lock" size={17} /> Secure checkout · {price(subtotal, currency)}
              </a>
              <span className="sf-muted sf-center">Secure payment by {paymentLabel()}. Your cart is saved on this device.</span>
            </div>
          </>
        )}
      </aside>
    </>
  );
}

export function NotifyDialog({
  product,
  email,
  onClose,
  onDone,
  closing = false,
}: {
  product: Product;
  email: string | null;
  onClose: () => void;
  onDone: (message: string) => void;
  /** Closed a moment ago, only finishing its exit picture (flag livelyMotion): inert and out of the accessibility tree. */
  closing?: boolean;
}) {
  const [value, setValue] = useState(email ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [badEmail, setBadEmail] = useState(false);
  const errorId = useId();
  const panel = useRef<HTMLFormElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  // a modal while open; the email box (data-autofocus) takes the focus
  useModalFocus(panel, { open: !closing, onClose, keep: [backdrop] });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setBadEmail(false);
    try {
      await api("/alerts", { method: "POST", body: JSON.stringify({ email: value.trim(), variationId: product.variationId }) });
      onDone(`We'll email ${value.trim()} when it's back`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the alert.");
      setBadEmail(refusedAddress(err));
      setBusy(false);
    }
  };

  return (
    <>
      <div
        ref={backdrop}
        className="sh-overlay"
        data-state={closing ? "closing" : undefined}
        inert={closing || undefined}
        onClick={onClose}
      />
      <form
        ref={panel}
        className="sf-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notify-title"
        aria-hidden={closing || undefined}
        data-state={closing ? "closing" : undefined}
        inert={closing || undefined}
        onSubmit={submit}
      >
        <div className="sf-dialog__head">
          <span className="sh-eyebrow" style={{ color: "var(--blue)" }}>
            Restock alert
          </span>
          <button type="button" className="sh-icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <h2 id="notify-title" className="sh-display">
          {product.name}
        </h2>
        <p className="sf-muted">Sold out right now. Leave your email and we'll let you know the moment it's restocked.</p>
        <input
          data-autofocus
          aria-label="Your email"
          aria-invalid={badEmail || undefined}
          aria-describedby={error ? errorId : undefined}
          className="sh-input"
          type="email"
          required
          placeholder="you@example.com"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {error && (
          <span id={errorId} className="sf-error" role="alert">
            {error}
          </span>
        )}
        <button className="sh-btn" disabled={busy}>
          {busy ? "Saving…" : "Notify me"}
        </button>
      </form>
    </>
  );
}

export function AccountMenu({ email, user, onSignOut }: { email: string | null; user: AppUser | null; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const layer = usePresence(open, 200);
  const ref = useRef<HTMLDivElement>(null);
  // signed out: fetch the sign-in form once the page is idle, so it is there (and takes focus) the moment the menu opens
  useEffect(() => {
    if (email) return;
    const load = preloadSignIn;
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(load, { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(load, 2000);
    return () => clearTimeout(t);
  }, [email]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  // a popover panel, not a menu: it holds a sign-in form or a few links. Focus moves into it on open, Escape closes it and focus goes back
  // to the button; Tab is not trapped (a click or Tab outside simply leaves it open until the next outside press)
  const menuRef = useRef<HTMLDivElement>(null);
  useModalFocus(menuRef, { open: open && !layer.closing, modal: false, onClose: () => setOpen(false) });

  // Whatever the screen width, keep the popover on screen: if it hangs past an edge, shift it back (the sheet layout
  // for narrow screens is fixed and never needs this).
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const el = menuRef.current;
      if (!el || getComputedStyle(el).position !== "absolute") return;
      el.style.transform = "";
      const r = el.getBoundingClientRect();
      const margin = 8;
      const shift = r.left < margin ? margin - r.left : r.right > window.innerWidth - margin ? window.innerWidth - margin - r.right : 0;
      if (shift) el.style.transform = `translateX(${Math.round(shift)}px)`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, email]);

  // Close the menu once a sign-in from it succeeds; the storefront shows the welcome.
  useEffect(() => {
    if (email) setOpen(false);
  }, [email]);

  const isStaff = !!user && user.role !== "customer"; // the accountant has a page there too
  const name = greetingName(user);

  return (
    <div className="sf-account" ref={ref}>
      <button
        type="button"
        className={`sf-head-link ${email ? "sf-account__btn" : ""}`}
        onClick={() => setOpen((o) => !o)}
        // signed out: a pointer on the button or focus on it starts the sign-in form's fetch, if the idle fetch has not yet
        onPointerEnter={email ? undefined : preloadSignIn}
        onFocus={email ? undefined : preloadSignIn}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={email ? `Account: signed in as ${email}` : "Sign in"}
      >
        {email ? (
          <>
            <span className="sf-avatar" aria-hidden>
              {name.charAt(0).toUpperCase()}
            </span>
            <span className="sf-account__hi">Hi, {name}</span>
          </>
        ) : (
          "Sign in"
        )}
      </button>
      {layer.mounted && (
        <div
          className="sf-menu"
          role="dialog"
          aria-label={email ? "Your account" : "Sign in"}
          ref={menuRef}
          data-state={layer.closing ? "closing" : undefined}
          inert={layer.closing || undefined}
          aria-hidden={layer.closing || undefined}
        >
          <button type="button" className="sf-menu__close" onClick={() => setOpen(false)} aria-label="Close">
            ×
          </button>
          {email ? (
            <>
              <div className="sf-menu__who">
                <span className="sf-avatar sf-avatar--lg" aria-hidden>
                  {name.charAt(0).toUpperCase()}
                </span>
                <div>
                  <b>{name}</b>
                  <span>{email}</span>
                </div>
              </div>
              {isStaff && <a href="/admin">Store admin ↗</a>}
              {isOn("rewards") && <a href="/rewards">Rewards</a>}
              {isOn("account") && <a href="/account">Your Account</a>}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSignOut();
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <div className="sf-menu__label">Sign in or create an account to sync your wishlist and track orders</div>
              <div className="sf-menu__signin">
                <SignInArea />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Shown for a few seconds right after someone signs in or creates an account. */
export function WelcomeCard({ user, isNew, onClose }: { user: AppUser; isNew: boolean; onClose: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, 6000);
    return () => window.clearTimeout(t);
  }, [onClose]);
  useEscape(onClose);
  const name = greetingName(user);
  const isStaff = user.role !== "customer";
  return (
    <div className="sf-welcome" role="status" aria-live="polite">
      <span className="sf-avatar sf-avatar--lg" aria-hidden>
        {name.charAt(0).toUpperCase()}
      </span>
      <div className="sf-welcome__body">
        <b>{isNew ? `Welcome to Spin Hobby, ${name}!` : `Welcome back, ${name}!`}</b>
        <span>
          {isNew
            ? "Your account is ready. Wishlist items and orders are now saved to it."
            : "You're signed in. Your wishlist and orders are synced."}
        </span>
        {isStaff && <a href="/admin">Go to store admin →</a>}
      </div>
      <button type="button" className="sf-welcome__close" onClick={onClose} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
