import { lazy, Suspense, useLayoutEffect, useRef } from "react";
import { NavLink, Outlet, useLocation, useNavigationType } from "react-router-dom";
import "../components/styles/tokens.scss";
import "./siteLayout.scss";
import { useLocalState, useTheme } from "./hooks";
import SiteFooter from "./SiteFooter";
import { ShopLogo } from "./ShopLogo";
import { holdPlace } from "./storefront/placeHold";

// the first-sign-in welcome, fetched with these pages rather than with the shop's first page (it is checked on every page here)
const WelcomeGate = lazy(() => import("./welcome/Welcome").then((m) => ({ default: m.WelcomeGate })));

/**
 * Header + footer for the plain content pages (support, terms, privacy). Add a page to the layout route in
 * App.tsx and it gets both. The storefront, checkout, admin, sign-in and maintenance pages are deliberately
 * outside it: they have their own chrome.
 */
/** The links in the content pages' header: into the shop first, then the pages a visitor of one tends to want next. */
const SITE_LINKS = [
  { to: "/new-arrivals", label: "New arrivals" },
  { to: "/pre-orders", label: "Pre-orders", section: "Pre-Orders" },
  { to: "/events", label: "Events" },
  { to: "/about", label: "About" },
  { to: "/support", label: "Support" },
];

/** How far down each content page was left, for Back and Forward. Kept outside the layout, so Back from the shop works too. */
const places = new Map<string, number>();
/** The browser's own scroll setting as it was before a #place address changed it. */
const restorations = new Map<string, ScrollRestoration>();

/**
 * Where a content page opens: a new page at its top, Back and Forward where the visitor left it. An address with a #place is left to
 * the page (/support#shipping opens that answer), except on Back to one already seen. A layout effect, so it is done before the page
 * is painted, and after the page's own layout effects (Support's scroll to its answer), which Back overrides.
 */
function useContentScroll() {
  const { key, pathname, hash } = useLocation();
  const navType = useNavigationType();
  useLayoutEffect(() => {
    // with the address, as the router calls every entry it did not make itself "default" (the page first opened, a plain #place link)
    const place = `${key} ${pathname}${hash}`;
    const address = window.location.href;
    const onScroll = () => {
      // once the address has moved on, the browser may scroll this page while the next one is still on its way: not the visitor's place
      if (window.location.href === address) places.set(place, window.scrollY);
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    // on Back to a #place the browser scrolls to it once more, after this effect: not on this entry (put back for the next one)
    const restoration = restorations.get(place) ?? window.history.scrollRestoration;
    if (hash) {
      restorations.set(place, restoration);
      window.history.scrollRestoration = "manual";
    }

    let release: (() => void) | undefined;
    if (navType === "POP") {
      // one not seen since the site was loaded is put back by the browser itself, unless the shop page has told it not to
      const y = places.get(place);
      if (y !== undefined) release = holdPlace({ y });
      else if (!hash && window.history.scrollRestoration === "manual") window.scrollTo({ top: 0, behavior: "instant" });
    } else if (!hash) {
      places.set(place, 0);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    return () => {
      window.removeEventListener("scroll", onScroll);
      release?.();
      if (hash) window.history.scrollRestoration = restoration;
    };
  }, [key, pathname, hash, navType]);
}

export default function SiteLayout() {
  useContentScroll();
  const content = useRef<HTMLDivElement>(null);
  const { theme, toggle } = useTheme();
  // Pre-orders leads to an empty page while none are open: hidden when the shop last counted none on this device (the storefront
  // keeps that count, Storefront.tsx "sf-empty-sections"); shown when it doesn't know
  const [emptySections] = useLocalState<string[]>("sf-empty-sections", []);
  return (
    <div className="sh sl">
      {/* focus is moved here rather than by the address: a #content in it would be one more step for Back */}
      <a
        className="sl-skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          content.current?.focus({ preventScroll: true });
        }}
      >
        Skip to content
      </a>
      <header className="sl-header">
        <a href="/" className="sl-logo" aria-label="Spin Hobby home">
          <ShopLogo />
        </a>
        {/* the same few ways back into the shop on every content page: a visitor who lands on Events or Support is one tap from the products */}
        <nav className="sl-nav" aria-label="Site">
          {SITE_LINKS.filter((l) => !l.section || !emptySections.includes(l.section)).map((l) => (
            <NavLink key={l.to} to={l.to} className={({ isActive }) => (isActive ? "is-active" : "")}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="sl-actions">
          <button type="button" className="sh-icon-btn" onClick={toggle} title="Toggle theme" aria-label="Toggle dark mode">
            {theme === "dark" ? "☀" : "☾"}
          </button>
          <a href="/" className="sl-shop">
            Shop now
          </a>
        </div>
      </header>
      {/* a div: each page brings its own <main> */}
      <div ref={content} className="sl-main" id="content" tabIndex={-1} data-focus-start="">
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </div>
      <SiteFooter />
      <Suspense fallback={null}>
        <WelcomeGate />
      </Suspense>
    </div>
  );
}
