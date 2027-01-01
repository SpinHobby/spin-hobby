import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import "../../components/styles/tokens.scss";
import "../storefront/storefront.scss"; // previews render real storefront components
// the shared panel styles load before the admin's own, which refine a few of them
import "../../components/styles/components.scss";
import "./admin.scss";
import { Banner, PanelLayout, PanelStatus } from "../../components";
import { api } from "../../lib/api";
import { SignInPanel } from "../SignIn";
import { initials, relativeAge } from "../format";

function syncAgo(iso: string | null | undefined) {
  if (!iso) return "never";
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  return `${relativeAge(iso)} ago`;
}
import { useAuth, useTheme, useToast } from "../hooks";
import { useDocumentHead } from "../seo";
import { useStoreConfig } from "../storeConfig";
import { hashTarget } from "../storefront/keepPlace.js";
import { SCREENS, useAdminData, type Screen } from "./data";
import { AccountsScreen } from "./Accounts";
import { DiscountsScreen } from "./Discounts";
import { RewardsScreen } from "./Rewards";
import { SalesScreen } from "./Sales";
import { BroadcastsScreen } from "./Broadcasts";
import { ReviewsScreen } from "./Reviews";
import { RequestsScreen } from "./Requests";
import { SearchScreen } from "./SearchScreen";
import { AuditScreen } from "./Audit";
import { CategoriesScreen } from "./Categories";
import { SeriesNamesScreen } from "./SeriesNames";
import { ImportsScreen } from "./Imports";
import { PhotosScreen } from "./PhotoQueue";
import { DescriptionsScreen } from "./Descriptions";
import { GleamshelfScreen } from "./Gleamshelf";
import { BarcodesScreen } from "./Barcodes";
import { CharacterDataScreen } from "./CharacterData";
import { CatalogHealthScreen } from "./CatalogHealth";
import { ProductListsScreen } from "./ProductLists";
import { isOn } from "../../features";
import { preloadPhotoEditor } from "./photoEditorChunk";
import { DashboardScreen, HomepageScreen, ProductsScreen, SettingsScreen, type Ctx } from "./Screens";
import { OrdersScreen } from "./OrdersScreen";
import { linkedOrderId, openLinkedOrderNow, useNewPaidOrders, useOrderLinkChanges, useToShipCount } from "./orderWatch";

// Admin > Avatar: only fetched when opened (it brings Gleamshelf's editor package)
const AvatarScreen = lazy(() => import("./AvatarScreen"));

const LOGO = "/logo/logo%20cropped.png";

export default function Admin() {
  useDocumentHead({ title: "Admin | Spin Hobby", description: "Admin", path: "/admin", noindex: true });
  // what checkout really uses: on a local copy with no payment keys that is a test payment, whatever the setting says
  const checkoutProvider = useStoreConfig()?.provider;
  const auth = useAuth();
  const { theme, toggle } = useTheme();
  const { toast, flash } = useToast();
  const isStaff = auth.user?.role === "staff" || auth.user?.role === "owner";
  const isOwner = auth.user?.role === "owner";
  // sees only Audit, and can change nothing there
  const isAccountant = auth.user?.role === "accountant";
  // Audit is only for owners, the accountant and the staff the owner allowed (the API checks too)
  const canAudit = isOwner || !!auth.user?.canAudit;
  const showAvatar = isStaff && isOn("avatarStudio");
  const screens: Screen[] = [
    ...SCREENS,
    ...(showAvatar ? (["Avatar"] as const) : []),
    ...(canAudit ? (["Audit"] as const) : []),
    ...(isOwner ? (["Accounts", "Discounts"] as const) : []),
    ...(isOwner && isOn("rewards") ? (["Rewards"] as const) : []),
    ...(isOn("saleEvents") ? (["Sales"] as const) : []),
    ...(isOwner && isOn("emailBroadcasts") ? (["Send news"] as const) : []),
  ];
  const { data, setData, reload } = useAdminData(isStaff);
  // the photo editor is loaded up front, so a release made while this page is open cannot stop it opening (photoEditorChunk.ts)
  useEffect(() => {
    if (isStaff) preloadPhotoEditor();
  }, [isStaff]);

  const [screen, setScreenState] = useState<Screen>(() => {
    const hash = hashTarget(window.location.hash) ?? "";
    if (linkedOrderId() !== null) return "Orders"; // /admin#Orders/1234 opens that order (orderWatch.ts)
    return (SCREENS as string[]).includes(hash) ||
      hash === "Audit" ||
      hash === "Accounts" ||
      hash === "Discounts" ||
      (hash === "Rewards" && isOn("rewards")) ||
      (hash === "Sales" && isOn("saleEvents")) ||
      (hash === "Send news" && isOn("emailBroadcasts")) ||
      (hash === "Avatar" && isOn("avatarStudio"))
      ? (hash as Screen)
      : "Dashboard";
  });
  // orders paid since the Orders list was last seen: a "new" badge on its tab
  const newPaid = useNewPaidOrders(isStaff, screen === "Orders");
  const [productFilter, setProductFilter] = useState("All");
  const [orderTab, setOrderTab] = useState("All");
  const [syncing, setSyncing] = useState(false);

  const go = useCallback((next: Screen, extra?: { productFilter?: string; orderTab?: string }) => {
    setScreenState(next);
    if (extra?.productFilter) setProductFilter(extra.productFilter);
    if (extra?.orderTab) setOrderTab(extra.orderTab);
    window.history.replaceState(null, "", `#${next}`); // PanelLayout scrolls to the top and eases the new screen in
  }, []);

  // the same object until something in it changes: a toast coming and going must not look like news to the screens
  const ctx = useMemo<Ctx>(
    () => ({ data, setData, reload, isOwner, flash, go, productFilter, setProductFilter, orderTab, setOrderTab }),
    [data, setData, reload, isOwner, flash, go, productFilter, orderTab],
  );

  // an order's address pasted into an admin already open: show Orders, which opens it (orderWatch.ts)
  useOrderLinkChanges(
    useCallback(() => {
      if (screen === "Orders") openLinkedOrderNow();
      else go("Orders");
    }, [screen, go]),
  );

  // Sidebar badges come straight from the server's dashboard numbers (to ship: the Orders list's, when it is newer).
  const toShipCount = useToShipCount(data.dashboard?.toShip ?? 0);
  const lowCount = data.dashboard?.lowStock ?? 0;

  if (!auth.ready) {
    return (
      <div className="sh ad-gate">
        <div className="ad-gate__card">
          <img src={LOGO} alt="Spin Hobby" />
          <div className="sh-skeleton" style={{ height: 14, width: "70%" }} />
        </div>
      </div>
    );
  }
  if (auth.session && isAccountant)
    return (
      <PanelLayout
        tag="BOOKS"
        navLabel="Admin"
        tabs={[{ key: "Audit", label: "Audit" }]}
        active="Audit"
        onSelect={() => undefined}
        title="Audit"
        topActions={<TopActions theme={theme} toggle={toggle} email={auth.email} role="Accountant" signOut={auth.signOut} />}
        toast={toast}
      >
        <AuditScreen isOwner={false} canEdit={false} flash={flash} />
      </PanelLayout>
    );
  if (!auth.session || !isStaff) {
    return <Gate signedInAs={auth.session ? auth.email : null} onSignOut={auth.signOut} />;
  }

  const syncNow = async () => {
    if (!isOwner) {
      flash("Only the owner can run a full Square sync");
      return;
    }
    setSyncing(true);
    try {
      await api("/admin/square/sync", { method: "POST" });
      flash("Synced catalog & inventory from Square");
      reload();
    } catch (e) {
      flash(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const lastSync = data.readiness?.lastSyncAt;
  const connected = !!data.readiness?.appAndLocationConnected;

  return (
    <PanelLayout
      tag="ADMIN"
      navLabel="Admin"
      tabs={screens.map((n) => ({
        key: n,
        label: n,
        badge: n === "Orders" ? toShipCount : n === "Products" ? lowCount : 0,
        alert: n === "Orders" && newPaid > 0 ? `${newPaid} new` : undefined,
      }))}
      active={screen}
      onSelect={(n) => go(n)}
      title={screen}
      footer={
        <>
          <PanelStatus color={connected ? "#3fbf92" : "#f06a6e"}>
            {connected
              ? lastSync
                ? `Square connected · synced ${syncAgo(lastSync)}`
                : "Square connected · not synced yet"
              : "Square not connected"}
          </PanelStatus>
          <PanelStatus color="var(--gold)">
            Payments:{" "}
            {checkoutProvider === "test"
              ? "test payments (no money)"
              : !data.settingsLoaded
                ? "not known"
                : data.settings.payment_provider === "square"
                  ? "Square"
                  : "PayPal"}
          </PanelStatus>
          <button type="button" className="ui-side__sync" onClick={syncNow} disabled={syncing}>
            {syncing ? "Syncing…" : "Sync with Square"}
          </button>
        </>
      }
      topActions={<TopActions theme={theme} toggle={toggle} email={auth.email} role={isOwner ? "Owner" : "Staff"} signOut={auth.signOut} />}
      banner={
        data.errors.length > 0 && (
          <Banner tone="error" action={{ label: "Retry", onClick: reload }}>
            Some data couldn't load: {data.errors.join(" · ")}
          </Banner>
        )
      }
      toast={toast}
    >
      {screen === "Dashboard" && <DashboardScreen ctx={ctx} />}
      {screen === "Products" && <ProductsScreen ctx={ctx} />}
      {screen === "Imports" && <ImportsScreen ctx={ctx} />}
      {screen === "Photos" && <PhotosScreen ctx={ctx} />}
      {screen === "Descriptions" && <DescriptionsScreen ctx={ctx} />}
      {screen === "Gleamshelf" && <GleamshelfScreen ctx={ctx} />}
      {screen === "Barcodes" && <BarcodesScreen ctx={ctx} />}
      {screen === "Characters" && <CharacterDataScreen ctx={ctx} />}
      {screen === "Catalog health" && <CatalogHealthScreen ctx={ctx} />}
      {screen === "Product lists" && <ProductListsScreen ctx={ctx} />}
      {screen === "Categories" && <CategoriesScreen ctx={ctx} />}
      {screen === "Series" && <SeriesNamesScreen ctx={ctx} />}
      {screen === "Orders" && <OrdersScreen ctx={ctx} />}
      {screen === "Reviews" && <ReviewsScreen ctx={ctx} />}
      {screen === "Requests" && <RequestsScreen ctx={ctx} />}
      {screen === "Search" && <SearchScreen ctx={ctx} />}
      {screen === "Homepage" && <HomepageScreen ctx={ctx} />}
      {screen === "Settings" && <SettingsScreen ctx={ctx} />}
      {screen === "Avatar" && showAvatar && (
        <Suspense fallback={<p className="ad-muted">Loading…</p>}>
          <AvatarScreen />
        </Suspense>
      )}
      {screen === "Audit" &&
        (canAudit ? (
          <AuditScreen isOwner={isOwner} canEdit flash={flash} />
        ) : (
          <p className="ad-muted">Ask the owner for access to Audit.</p>
        ))}
      {screen === "Discounts" &&
        (isOwner ? <DiscountsScreen ctx={ctx} /> : <p className="ad-muted">Only owners can manage discount codes.</p>)}
      {screen === "Rewards" &&
        isOn("rewards") &&
        (isOwner ? <RewardsScreen ctx={ctx} /> : <p className="ad-muted">Only owners can manage rewards.</p>)}
      {screen === "Sales" && isOn("saleEvents") && <SalesScreen ctx={ctx} />}
      {screen === "Send news" &&
        isOn("emailBroadcasts") &&
        (isOwner ? <BroadcastsScreen flash={flash} /> : <p className="ad-muted">Only owners can send news.</p>)}
      {screen === "Accounts" &&
        (isOwner ? (
          <AccountsScreen ctx={ctx} myId={auth.user?.id ?? null} />
        ) : (
          <p className="ad-muted">Only owners can manage accounts.</p>
        ))}
    </PanelLayout>
  );
}

function TopActions({
  theme,
  toggle,
  email,
  role,
  signOut,
}: {
  theme: string;
  toggle: () => void;
  email: string | null;
  role: string;
  signOut: () => void;
}) {
  return (
    <>
      <button type="button" className="ui-theme" onClick={toggle} aria-label="Toggle dark mode">
        {theme === "dark" ? "☀" : "☾"}
      </button>
      <a href="/" target="_blank" rel="noreferrer" className="ui-top__store">
        View store ↗
      </a>
      <div className="ui-user" title={email ?? "Demo"}>
        <span className="ui-avatar">{initials(email)}</span>
        <span className="ui-user__role">{role}</span>
        <button type="button" className="ui-user__out" onClick={signOut}>
          Sign out
        </button>
      </div>
    </>
  );
}

function Gate({ signedInAs, onSignOut }: { signedInAs: string | null; onSignOut: () => void }) {
  return (
    <div className="sh ad-gate">
      <div className="ad-gate__card">
        <div className="ad-gate__brand">
          <img src={LOGO} alt="Spin Hobby" />
          <span className="ad-tag">ADMIN</span>
        </div>
        {signedInAs ? (
          <>
            <h1 className="sh-display">No admin access yet</h1>
            <p>
              You're signed in as <b>{signedInAs}</b>, but this account isn't staff or owner. Ask the store owner to add your email to the
              admin list, then sign in again.
            </p>
            <button type="button" className="sh-btn" onClick={onSignOut}>
              Sign out
            </button>
          </>
        ) : (
          <>
            <h1 className="sh-display">Staff sign in</h1>
            <p>Manage products, orders, homepage content and payments for spinhobby.com.</p>
            <SignInPanel returnPath="/admin" />
          </>
        )}
        <a href="/" className="ad-gate__back">
          ← Back to the store
        </a>
      </div>
    </div>
  );
}
