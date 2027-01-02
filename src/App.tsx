import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import Storefront from "./v3/storefront/Storefront";
import MaintenancePage from "./v3/MaintenancePage";
import type { StoreConfig } from "./v3/storeConfig";
import SiteLayout from "./v3/SiteLayout";
import { isRecoveryLink } from "./lib/api";
import { isOn } from "./features";
import { ShopMusicHost } from "./v3/storefront/ShopPlaylist";
import { ShopTheme } from "./v3/storefront/ShopTheme";
import { RouteAnnouncer } from "./components/navigation/RouteAnnouncer";
import { takeKeptLink } from "./v3/storefront/keptItem";
import { startStorefrontReads } from "./v3/storefront/prefetch";
import { prefetchSignupTerms } from "./v3/email/signupTerms";

// the shop assistant's chat button: only fetched where it is on (src/features.ts)
const ShopAssistant = lazy(() => import("./v3/assistant/ShopAssistant"));

// The admin bundle is only downloaded by staff visiting /admin.
const Admin = lazy(() => import("./v3/admin/Admin"));
const Account = lazy(() => import("./v3/account/Account"));
const Checkout = lazy(() => import("./v3/checkout/Checkout"));
const Legal = lazy(() => import("./v3/legal/Legal"));
const Support = lazy(() => import("./v3/support/Support"));
const OrderStatus = lazy(() => import("./v3/support/OrderStatus"));
const Events = lazy(() => import("./v3/events/Events"));
const About = lazy(() => import("./v3/about/About"));
const Sold = lazy(() => import("./v3/sold/Sold"));
const Organizers = lazy(() => import("./v3/organizers/Organizers"));
const Rewards = lazy(() => import("./v3/rewards/Rewards"));
const Glossary = lazy(() => import("./v3/glossary/Glossary"));
const ConfirmEmailPage = lazy(() => import("./v3/email/EmailPages").then((m) => ({ default: m.ConfirmEmailPage })));
// a wishlist someone shared by link
const SharedWishlist = lazy(() => import("./v3/account/SharedWishlist"));
const ResetPassword = lazy(() => import("./v3/ResetPassword"));
// the shared building blocks shown live (local and staging only)
const UiKit = lazy(() => import("./components/showcase/ComponentsPage"));

// A password-reset email can only point at one address (Supabase's Site URL unless the redirect is
// allow-listed), so wherever its link lands, finish on the reset page before anything else runs.
if (isRecoveryLink() && !window.location.pathname.startsWith("/reset-password")) {
  window.history.replaceState(null, "", `/reset-password${window.location.hash}`);
}

// the emailed link to an item kept for this shopper: its token leaves the address before anything reads it
takeKeptLink();

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/admin/*"
          element={
            <Suspense fallback={null}>
              <Admin />
            </Suspense>
          }
        />
        {isOn("uiKit") && (
          <Route
            path="/ui-kit"
            element={
              <Suspense fallback={null}>
                <UiKit />
              </Suspense>
            }
          />
        )}
        {/* The account page brings its own chrome (PanelLayout: side tabs and top bar), like the admin. */}
        {isOn("account") && (
          <Route
            path="/account"
            element={
              <Suspense fallback={null}>
                <Account />
              </Suspense>
            }
          />
        )}
        {/* Plain content pages share one header + footer; everything else brings its own chrome. */}
        <Route element={<SiteLayout />}>
          <Route path="/legal/*" element={<Legal />} />
          <Route path="/support" element={<Support />} />
          <Route path="/order-status" element={<OrderStatus />} />
          <Route path="/events" element={<Events />} />
          <Route path="/about" element={<About />} />
          <Route path="/sold" element={<Sold />} />
          {isOn("organizerPage") && <Route path="/organizers" element={<Organizers />} />}
          {isOn("rewards") && <Route path="/rewards" element={<Rewards />} />}
          <Route path="/glossary" element={<Glossary />} />
          {isOn("emailSignup") && <Route path="/email/confirm" element={<ConfirmEmailPage />} />}
          {isOn("wishlistShare") && <Route path="/wishlist/shared" element={<SharedWishlist />} />}
        </Route>
        <Route
          path="/reset-password"
          element={
            <Suspense fallback={null}>
              <ResetPassword />
            </Suspense>
          }
        />
        <Route path="/terms" element={<Navigate to="/legal/terms" replace />} />
        <Route path="/privacy" element={<Navigate to="/legal/privacy" replace />} />
        <Route path="/*" element={<GatedApp />} />
      </Routes>
      {/* says each new page's title to screen readers and puts focus at its start */}
      <RouteAnnouncer />
      {/* the shop playlist, outside the routes so it keeps playing from page to page */}
      <ShopMusicHost />
      {/* the owner's storefront theme on every shopper page (Admin > Homepage > Theme) */}
      <ShopTheme />
    </BrowserRouter>
  );
}

/** Everything other than admin/legal/support: gated by maintenance mode. */
function GatedApp() {
  // undefined = still checking; null = config fetch failed, fail open rather
  // than blocking the whole storefront on a flag we couldn't read.
  const [config, setConfig] = useState<StoreConfig | null | undefined>(undefined);
  // A paid order's thank-you never waits for the settings: with the shop's server away, a reload still says that the order went through.
  // (With the details card of the checkoutTruth flag; a closed shop still shows its own page once the settings say so.)
  const { pathname, search } = useLocation();
  const thankYou =
    isOn("checkoutTruth") && pathname.startsWith("/checkout/success") && Number(new URLSearchParams(search).get("order")) > 0;

  useEffect(() => {
    // with the page's own data, asked for at the same time rather than once the settings have answered
    startStorefrontReads().then(setConfig);
    // the footer's email sign-up: its words arrive with the shop's first reads, so the form is there when the footer first draws
    if (isOn("emailSignup") && !window.location.pathname.startsWith("/checkout")) prefetchSignupTerms();
  }, []);

  if (config === undefined && !thankYou) {
    return null;
  }
  if (config?.maintenanceMode) {
    return <MaintenancePage message={config.maintenanceMessage} />;
  }
  return (
    <Routes>
      <Route
        path="/checkout/*"
        element={
          <Suspense fallback={null}>
            <Checkout />
          </Suspense>
        }
      />
      <Route
        path="/*"
        element={
          <>
            <Storefront />
            {isOn("shopAssistant") && (
              <Suspense fallback={null}>
                <ShopAssistant />
              </Suspense>
            )}
          </>
        }
      />
    </Routes>
  );
}
