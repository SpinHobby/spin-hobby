import { Link } from "react-router-dom";
import "./siteFooter.scss";
import { DISCORD_URL, EBAY_URL, INSTAGRAM_URL, SHOW_EBAY_STORE } from "./links";
import { ShopLogo } from "./ShopLogo";
import { isOn } from "../features";
import { EmailSignup } from "./email/EmailSignup";
import { useFooterReady } from "./email/signupTerms";

/** Footer for the standalone pages (support, legal). The storefront has its own richer one. */
export default function SiteFooter() {
  // with the email sign-up on, the footer draws once the form can draw with it, so the form never pushes the bottom line down
  const footer = useFooterReady();
  if (!footer.ready) return null;
  return (
    <footer className="sh-footer">
      <div className="sh-footer__grid">
        <div className="sh-footer__brand">
          <ShopLogo />
          <p>Official anime figures, plushies &amp; more. We bring the fun to everyone — since 2022.</p>
        </div>
        <nav className="sh-footer__col" aria-label="Shop">
          <span className="sh-footer__h">Shop</span>
          <a href="/">Back to the store</a>
          <Link to="/events">Events</Link>
          {isOn("organizerPage") && <Link to="/organizers">For event organizers</Link>}
          <Link to="/sold">Sold pieces</Link>
          {SHOW_EBAY_STORE && (
            <a href={EBAY_URL} target="_blank" rel="noreferrer">
              eBay store ↗
            </a>
          )}
        </nav>
        <nav className="sh-footer__col" aria-label="Help">
          <span className="sh-footer__h">Help</span>
          <Link to="/about">About us</Link>
          <Link to="/support">Help &amp; support</Link>
          <Link to="/support#shipping">Shipping &amp; duties</Link>
          <Link to="/support#returns">Returns &amp; damaged items</Link>
          <Link to="/glossary">Collector&apos;s glossary</Link>
          <Link to="/legal/terms">Terms of Service</Link>
          <Link to="/legal/privacy">Privacy Policy</Link>
        </nav>
        <nav className="sh-footer__col" aria-label="Community">
          <span className="sh-footer__h">Community</span>
          <a href={DISCORD_URL} target="_blank" rel="noreferrer">
            Discord
          </a>
          <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer">
            Instagram
          </a>
        </nav>
      </div>
      {footer.form && <EmailSignup source="content-page" />}
      <div className="sh-footer__bottom">
        <span>© {new Date().getFullYear()} Spin Hobby · spinhobby.com</span>
      </div>
    </footer>
  );
}
