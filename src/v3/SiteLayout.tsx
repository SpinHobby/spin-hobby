import { lazy, Suspense } from "react";
import { NavLink, Outlet } from "react-router-dom";
import "../components/styles/tokens.scss";
import "./siteLayout.scss";
import { useLocalState, useTheme } from "./hooks";
import SiteFooter from "./SiteFooter";
import { ShopLogo } from "./ShopLogo";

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

export default function SiteLayout() {
  const { theme, toggle } = useTheme();
  // Pre-orders leads to an empty page while none are open: hidden when the shop last counted none on this device (the storefront
  // keeps that count, Storefront.tsx "sf-empty-sections"); shown when it doesn't know
  const [emptySections] = useLocalState<string[]>("sf-empty-sections", []);
  return (
    <div className="sh sl">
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
      <div className="sl-main">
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
