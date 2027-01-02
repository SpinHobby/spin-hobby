import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useAnnouncer, useCloseWhenDocked, useEnterAnimation, useModalFocus, useSlidingIndicator } from "../hooks";
import "../styles/tokens.scss";
import "../styles/components.scss";

export interface PanelTab<K extends string = string> {
  key: K;
  label: string;
  /** A count shown beside the tab (hidden at 0). */
  badge?: number;
  /** News since the tab was last opened ("3 new"), in a red badge before the count; it is also said to screen readers with the tab. */
  alert?: string;
}

/**
 * A page with a dark panel of tabs on the left, a bar across the top, and the chosen tab's content. The admin is built with it; so is any page
 * that works the same way (an account page: Orders, Wishlist, Addresses, Profile). On a phone the panel slides in from a ☰ button.
 *
 *   <PanelLayout tag="MY ACCOUNT" tabs={tabs} active={tab} onSelect={setTab} title="Orders">…</PanelLayout>
 */
export function PanelLayout<K extends string>({
  tabs,
  active,
  onSelect,
  title,
  tag,
  brandHref = "/",
  logo = "/logo/logo%20cropped.png",
  navLabel,
  footer,
  topActions,
  banner,
  toast,
  className,
  children,
}: {
  tabs: PanelTab<K>[];
  active: K;
  onSelect: (key: NoInfer<K>) => void;
  /** The page heading in the top bar (usually the active tab's label). */
  title: ReactNode;
  /** The small gold label beside the logo ("ADMIN", "MY ACCOUNT"). */
  tag?: string;
  brandHref?: string;
  logo?: string;
  /** What screen readers call the tab list. */
  navLabel?: string;
  /** Status lines or a button at the bottom of the panel. */
  footer?: ReactNode;
  /** Buttons and links on the right of the top bar (theme toggle, user menu...). */
  topActions?: ReactNode;
  /** A notice above the content (see Banner). */
  banner?: ReactNode;
  /** A short message at the bottom of the screen (from useToast). */
  toast?: ReactNode;
  /** A class of the page's own on the outermost element, for styles that are meant for this page and not for the admin. */
  className?: string;
  children: ReactNode;
}) {
  const [navOpen, setNavOpen] = useState(false);
  // on phones the panel is a sheet over the page: a modal while it is open (focus in, Tab inside, Escape, focus back to ☰)
  const side = useRef<HTMLElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  useModalFocus(side, { open: navOpen, onClose: () => setNavOpen(false), keep: [backdrop] });
  useCloseWhenDocked(side, navOpen, () => setNavOpen(false));
  const ind = useSlidingIndicator<HTMLElement>(active, "y");
  // Whenever the tab changes (a click here, or the page switching it, e.g. a dashboard tile opening Orders), the new content starts at
  // the top and eases in with a short fade and rise, so switching feels like moving, not flashing. Pages don't need to do either.
  const content = useEnterAnimation<HTMLElement>(active, 8);
  const shown = useRef(active);
  useLayoutEffect(() => {
    if (shown.current === active) return;
    shown.current = active;
    window.scrollTo({ top: 0 });
  }, [active]);
  // A text toast is said through the site's one live region, which stays outside any open drawer: a drawer makes the rest of the page
  // inert, so a toast caused from inside it (a failed refund in the order drawer) would otherwise be shown but never read.
  const say = useAnnouncer();
  const toastText = typeof toast === "string" || typeof toast === "number" ? String(toast) : null;
  useEffect(() => {
    if (toastText) say(toastText);
  }, [toastText, say]);
  const select = (key: K) => {
    onSelect(key);
    setNavOpen(false);
  };
  return (
    <div className={`sh ui-panel ${className ?? ""}`.trim()}>
      {navOpen && <div ref={backdrop} className="sh-overlay ui-nav-overlay" onClick={() => setNavOpen(false)} />}
      <aside
        ref={side}
        className={`ui-side ${navOpen ? "is-open" : ""}`}
        aria-label={navOpen ? "Menu" : undefined}
        role={navOpen ? "dialog" : undefined}
        aria-modal={navOpen || undefined}
      >
        <div className="ui-side__brand">
          <a href={brandHref}>
            <img src={logo} alt="Spin Hobby" />
          </a>
          {tag && <span className="ui-tag">{tag}</span>}
        </div>
        <nav ref={ind.ref} className="ui-side__nav" aria-label={navLabel ?? tag ?? "Sections"}>
          <span className={`ui-ind ui-side__ind ${ind.ready ? "is-ready" : ""}`} style={ind.style} aria-hidden />
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              data-on={active === t.key}
              className={active === t.key ? "is-active" : ""}
              aria-current={active === t.key ? "page" : undefined}
              onClick={() => select(t.key)}
            >
              <span className="ui-side__item">
                <span className="ui-side__dot" />
                {t.label}
              </span>
              {t.alert && <span className="ui-side__badge ui-side__badge--alert">{t.alert}</span>}
              {!!t.badge && t.badge > 0 && <span className="ui-side__badge">{t.badge}</span>}
            </button>
          ))}
        </nav>
        {footer && <div className="ui-side__foot">{footer}</div>}
      </aside>

      <div className="ui-main">
        <header className="ui-top">
          <button type="button" className="sh-icon-btn ui-burger" onClick={() => setNavOpen(true)} aria-label="Open menu">
            ☰
          </button>
          <h1 className="sh-display">{title}</h1>
          {topActions}
        </header>
        <main ref={content} className="ui-content">
          {banner}
          {children}
        </main>
      </div>
      {toast && (
        <div key={String(toast)} className="sh-toast" role={toastText ? undefined : "status"} aria-live={toastText ? undefined : "polite"}>
          {toast}
        </div>
      )}
    </div>
  );
}

/** One status line at the bottom of the panel: a coloured dot and a short text. */
export function PanelStatus({ color, children }: { color: string; children: ReactNode }) {
  return (
    <div className="ui-side__status">
      <span className="ui-dot" style={{ background: color }} />
      <span>{children}</span>
    </div>
  );
}
