import {
  FormEvent,
  Fragment,
  lazy,
  Suspense,
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isOn } from "../../features";
import { track } from "../../lib/analytics";
import { PointsChip } from "../rewards/PointsChip";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import "../../components/styles/tokens.scss";
import "./storefront.scss";
import { handlingLabel, price, normalizeStatus, storeFormat, type Currency } from "../format";
import { eventDateShort, isPastEvent, recentPastEvents } from "../events/dates";
import { useEvents } from "../events/useEvents";
import { useAuth, useLocalState, useTheme, useToast } from "../hooks";
import {
  useContentSwap,
  useEnterAnimation,
  useHeld,
  inPageTransition,
  isOpeningPage,
  isRestoring,
  livelyOn,
  mainPhotoReady,
  runPhotoTransition,
  setRestoring,
  type ToastInput,
  useAnnouncer,
  useCloseWhenDocked,
  useModalFocus,
  usePresence,
  useScrollFade,
  useSlidingIndicator,
} from "../../components/hooks";
import "../../components/styles/motion.scss";
import { ScrollRow } from "../../components/layout/ScrollRow";
import { useDocumentHead } from "../seo";
import type { Product } from "../types";
import { BannerAds } from "../../components/shop/BannerAds";
import { MASCOTS } from "../mascots";
import { EndOfGrid, ToastPeek } from "./MascotMoments";
import { ShopIcon, type ShopIconName } from "../../components/shop/Icons";
import { RollNumber } from "../../components/RollNumber";
import { RecentlySold } from "../../components/shop/RecentlySold";
import { SeriesTiles } from "../../components/shop/SeriesTiles";
import { bannerAds, type BannerAd } from "../../components/shop/adRules";
import { freeShippingLabel, offersFreeShipping, useStoreConfig } from "../storeConfig";
import { DEFAULT_LAYOUT, homeSections, layoutAttrs, type LayoutSection, type ProductView, type StorefrontLayout } from "./layout";
import {
  ALL,
  AVAIL,
  DEFAULT_AVAIL,
  NAV,
  PRICES,
  SORTS,
  productIdFromPath,
  productPath,
  purchaseCap,
  startBuyNow,
  BUY_NOW_PATH,
  useCart,
  useProducts,
  useSoldCount,
  isPlainHome,
  NO_FILTERS,
  useStorefront,
  useWishlist,
  type Filters,
  type NavKey,
  type ShopSort,
} from "./data";
import { AccountMenu, CartDrawer, NotifyDialog, WelcomeCard } from "./Overlays";
import { useCartArrival } from "./cartArrival";
import { AnnouncementSlot } from "./AnnouncementBar";
import { SponsorBadge } from "./SponsorBadge";
import { ProductPage } from "./ProductPage";
import { consumeSignupFlag } from "../../lib/api";
import { CategoryNav } from "./CategoryNav";
import { ShopPlaylistNav } from "./ShopPlaylist";
import { buildTree } from "../categoryTree";
import { DISCORD_URL, EBAY_URL, INSTAGRAM_URL, SHOW_EBAY_STORE } from "../links";
import { MiniRow, PreorderCard, ProductCard, ProductRow, type CardActions } from "./ProductViews";
import { RecentlyViewed } from "./RecentlyViewed";
import { Fresh } from "./Fresh";
import { Under35 } from "./Under35";
import { PriceEntries } from "./PriceEntries";
import { heldFrom, useHomeRows } from "./homeRows";
import { homeClickOf } from "./homeClicks";
import { HeroWait, ShopBody } from "./HomeTop";
import { ShopColumn, useBannerOnTop, useCloverShown } from "./bannerPlace";
import { priceEntryNamed, priceOfAddress } from "./priceRanges";
import { VarietyWall } from "./VarietyWall";
import { EventsBand } from "./EventsBand";
import { LazyBlock } from "./LazyBlock";
import { gridGuess, revealLazyBlocks, waitAgain } from "./lazyBlocks";
import { followHashJumps, holdHash, holding, holdPlace, placeNow, type Place } from "./placeHold";
import { hashTarget } from "./keepPlace.js";
import { SearchEmpty } from "./SearchEmpty";
import { useResultsNews } from "./resultsNews";
import { useHeaderTuck, usePhoneHeader } from "./headerTuck";
import { categoryTabs, tabPathOfCategory, type CategoryTab } from "./navTabs";
import { ShopFacts } from "./ShopFacts";
import { isWishlistSearch, seriesOfSearch, startFilters, WISHLIST_PATH } from "./startFilters";
import { SearchField } from "./SearchField";
import { rememberSearch } from "./searchSuggestData";
import { PreorderDigestBox } from "./Suggestions";
import { addedToast, shippingGap } from "./nudges";
import { flightArrivesIn, flyToCart, livelyCalm, watchPresses } from "./motion";
import { resized } from "../photo";
import {
  SECTIONS,
  breadcrumbJsonLd,
  categoryBySlug,
  categoryCopy,
  categoryPath,
  homeCopy,
  landingFromPath,
  priceCopy,
  sectionCopy,
  sectionPath,
  seriesCopy,
  seriesPath,
  titleFromSlug,
} from "./landing";
import { slugify } from "./data";
import { SearchSeries } from "./SearchSeries";
import { ShopLogo } from "../ShopLogo";
import { FOOTER_LINE } from "../footerLine";
import { EmailSignup } from "../email/EmailSignup";
import { useFooterReady } from "../email/signupTerms";

// the first-sign-in welcome is fetched only for an account that has not seen it yet, not with every page
const Welcome = lazy(() => import("../welcome/Welcome").then((m) => ({ default: m.Welcome })));

/** How long a list put back by Back stays marked data-restoring: longer than any entrance it holds back (the longest is about 0.7 s). */
const RESTORE_MS = 500;
const MASCOT = "/assets/transparent%20mascot%20chibi%20rotated.png";
/** The phone button that opens the category panel, and that panel's own title. */
const FILTERS_LABEL = isOn("denseHome") ? "Categories and filters" : "Filters";
const EVENT_COLORS = ["var(--red)", "var(--blue)", "var(--gold)", "var(--teal)"];

export default function Storefront() {
  const { theme, toggle: toggleTheme } = useTheme();
  const {
    toast,
    progress: toastProgress,
    action: toastAction,
    flash: showToast,
    hold: holdToast,
    release: releaseToast,
    dismiss: dismissToast,
  } = useToast(2400);
  // every message is also said once through the site's one polite live region (the toast itself is not a live region, so nothing is
  // read twice and nothing is missed because the toast was created together with its text)
  const say = useAnnouncer();
  const flash = useCallback(
    (message: ToastInput) => {
      showToast(message);
      say(typeof message === "string" ? message : message.text);
    },
    [showToast, say],
  );
  const auth = useAuth();
  const store = useStorefront();
  const cart = useCart();
  const wishlist = useWishlist(auth.user?.id ?? null, flash);
  const [currency, setCurrency] = useLocalState<Currency>("spinhobby-currency", "CAD");
  const config = useStoreConfig(); // applies admin shipping / handling / FX settings to all copy

  // With mixedGrid on, the first filters already follow the address (section, series, search), so the first list asked for is the right one
  // and not the whole shop's mixed order. Off: the plain home filters, as before.
  const [filters, setFilters] = useState<Filters>(() => startFilters());
  const [draftQuery, setDraftQuery] = useState(() => (isOn("mixedGrid") ? startFilters().query : ""));
  // The owner's layout. The last one seen is kept on this device, so a return visit doesn't flash the default layout first.
  const [seenLayout, setSeenLayout] = useLocalState<StorefrontLayout | null>("spinhobby-layout", null);
  useEffect(() => {
    if (config?.layout) setSeenLayout(config.layout);
  }, [config?.layout, setSeenLayout]);
  const layout = config?.layout ?? seenLayout ?? DEFAULT_LAYOUT;
  // How the shop lists products: cards, smaller cards (more per screen), or rows. The shop's default until the shopper picks one.
  const [pickedView, setView] = useLocalState<ProductView | null>("spinhobby-view-picked", null);
  const view = pickedView ?? layout.productView;
  const [cartOpen, setCartOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [notify, setNotify] = useState<Product | null>(null);
  // Layers that leave gracefully (flag livelyMotion): the real state above decides everything at once; these only keep the picture
  // there a moment longer, inert, while it plays its exit.
  const cartLayer = usePresence(cartOpen, 200);
  const filtersLayer = usePresence(filtersOpen, 200);
  const notifyLayer = usePresence(!!notify, 200);
  const notifyShown = useHeld(notify);
  // the add-to-cart toast: a new message replaces the old one in the same element at once (it never waits for an exit); it only
  // lingers, inert, when it goes away with nothing behind it
  const toastNow = !!toast && !cartOpen;
  const toastLayer = usePresence(toastNow, 200);
  const toastShown = useHeld(toastNow ? { text: toast, progress: toastProgress, action: toastAction } : null);
  const shopRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLFormElement>(null);
  const headerTuck = useHeaderTuck(headerRef, searchRef);
  const phoneHeader = usePhoneHeader();

  // The cart button gives a little bounce whenever something is added, so the shopper sees where it went.
  const [bump, setBump] = useState(0);
  const lastCount = useRef(cart.count);
  const bumpTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (cart.count > lastCount.current) {
      // with actionMotion on and a photo in the air, the bump waits until it lands
      const wait = isOn("actionMotion") ? flightArrivesIn() : 0;
      window.clearTimeout(bumpTimer.current);
      if (wait > 0) bumpTimer.current = window.setTimeout(() => setBump((b) => b + 1), wait);
      else setBump((b) => b + 1);
    }
    lastCount.current = cart.count;
  }, [cart.count]);
  useEffect(() => () => window.clearTimeout(bumpTimer.current), []);
  // changes made inside the open cart (a quantity, an add-on) are said too, as the new count and subtotal
  const cartSaid = useRef({ count: cart.count, subtotal: cart.subtotal });
  useEffect(() => {
    const was = cartSaid.current;
    cartSaid.current = { count: cart.count, subtotal: cart.subtotal };
    if (!cartOpen || (was.count === cart.count && was.subtotal === cart.subtotal)) return;
    say(`Cart: ${cart.count} ${cart.count === 1 ? "item" : "items"}, ${price(cart.subtotal, currency)}.`);
  }, [cart.count, cart.subtotal, cartOpen, currency, say]);
  const rootRef = useRef<HTMLDivElement>(null);
  // flag livelyMotion: which cart lines are new and whether free shipping was just reached, for the drawer (it only exists while open)
  const arrival = useCartArrival(cart.lines, cart.subtotal, storeFormat.freeShippingThresholdCents, cartOpen);
  // the header heart gives a small nudge when a saved count goes up (a press, never the first showing)
  const wishBtn = useRef<HTMLButtonElement>(null);
  const lastWished = useRef<number | null>(wishlist.loaded ? wishlist.count : null);
  useEffect(() => {
    const el = wishBtn.current;
    // the saved list arriving after sign-in or reload is not a press: the first loaded count is only remembered
    const before = wishlist.loaded ? lastWished.current : null;
    lastWished.current = wishlist.loaded ? wishlist.count : null;
    const up = before !== null && wishlist.count > before;
    if (!up || !el || !livelyOn()) {
      el?.removeAttribute("data-react");
      return;
    }
    el.removeAttribute("data-react");
    void el.offsetWidth;
    el.setAttribute("data-react", "");
    const t = window.setTimeout(() => el.removeAttribute("data-react"), 500);
    return () => {
      window.clearTimeout(t);
      el.removeAttribute("data-react");
    };
  }, [wishlist.count, wishlist.loaded]);
  // cards: a faint light follows the mouse inside the photo. One listener for the whole shop (not one per card), only for a mouse that
  // hovers, written once per frame, cleared when the pointer leaves or presses
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !livelyCalm() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let frame = 0;
    let lit: HTMLElement | null = null;
    let last: PointerEvent | null = null;
    const clear = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = null;
      lit?.style.removeProperty("--gx");
      lit?.style.removeProperty("--gy");
      lit = null;
    };
    const paint = () => {
      frame = 0;
      const e = last;
      if (!e || !(e.target instanceof Element)) return;
      const img = e.target.closest(".sf-card, .sf-pre")?.querySelector<HTMLElement>(".sf-img") ?? null;
      if (img !== lit) {
        lit?.style.removeProperty("--gx");
        lit?.style.removeProperty("--gy");
        lit = img;
      }
      if (!img) return;
      const r = img.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      img.style.setProperty("--gx", `${Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)).toFixed(1)}%`);
      img.style.setProperty("--gy", `${Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)).toFixed(1)}%`);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      last = e;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    root.addEventListener("pointermove", move, { passive: true });
    root.addEventListener("pointerleave", clear);
    root.addEventListener("pointerdown", clear);
    return () => {
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerleave", clear);
      root.removeEventListener("pointerdown", clear);
      clear();
    };
  }, []);
  /** The last thing pressed, so a product opened from a list of results can travel from its picture (flag "livelyMotion"). */
  const lastPress = useRef<{ el: Element; at: number } | null>(null);
  useEffect(() => {
    if (!isOn("livelyMotion")) return;
    const note = (e: Event) => {
      if (e.target instanceof Element) lastPress.current = { el: e.target, at: performance.now() };
    };
    document.addEventListener("click", note, true);
    return () => document.removeEventListener("click", note, true);
  }, []);
  useEffect(() => (isOn("actionMotion") ? watchPresses() : undefined), []);
  // livelyMotion: the root says so (data-lively), and so does <html> while the shop is on screen, because the page-change pictures
  // (::view-transition-*) live on the document, outside the root
  useEffect(() => {
    if (!isOn("livelyMotion")) return;
    const html = document.documentElement;
    html.setAttribute("data-lively", "on");
    return () => html.removeAttribute("data-lively");
  }, []);
  /** Puts an item in the cart at once; with actionMotion on its photo also flies to the cart button (decoration, never in the way). */
  const addToCart = (p: Product, qty = 1) => {
    cart.add(p, qty);
    if (isOn("actionMotion") && !cartOpen) flyToCart(rootRef.current, () => (p.images[0] ? resized(p.images[0], 112) : undefined));
  };
  const gap = shippingGap(cart.subtotal);

  // Greet people when they go from signed out to signed in (password, sign-up, or back from Google/Discord).
  const [welcome, setWelcome] = useState<{ isNew: boolean } | null>(null);
  const signedInId = auth.user?.id ?? null;
  const prevSignedInId = useRef(signedInId);
  useEffect(() => {
    if (signedInId && !prevSignedInId.current) setWelcome({ isNew: consumeSignupFlag() });
    if (!signedInId) setWelcome(null);
    prevSignedInId.current = signedInId;
  }, [signedInId]);
  const closeWelcome = useCallback(() => setWelcome(null), []);
  // A new account gets the welcome step (confirm the email, a few optional details) until it's saved or skipped, even after a
  // reload. A session saved before this existed has no `welcomed` and is left alone.
  const [welcomeDone, setWelcomeDone] = useState(false);
  const needsWelcome = Boolean(auth.user && auth.user.welcomed === false && !welcomeDone);

  // Product pages live at /product/<id> and share the header, cart and footer with the shop.
  // Back returns to the same scroll position in the shop.
  const location = useLocation();
  const navigate = useNavigate();
  const productId = productIdFromPath(location.pathname);
  const initialProduct = (location.state as { product?: Product } | null)?.product ?? null;
  // where the visitor was on each address they left (placeHold.ts), to put them back there on Back
  const scrollMemory = useRef(new Map<string, Place>()).current;
  // same-place restore of the grid (flag "livelyMotion"): skipped when the address changed or the page scrolled somewhere on purpose
  const hold = useRef<{ y: number; key: string; moved: boolean } | null>(null);
  const keyChangedAt = useRef(0);
  const pageScrollAt = useRef(0);
  const landedKey = useRef<string | null>(null);
  const landedProduct = useRef<string | null>(null);
  /** The last place on a product page that was held, and whether its hold was over when the address changed. */
  const productHold = useRef<{ place: string; over: boolean } | null>(null);

  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    const legacy = new URLSearchParams(window.location.search).get("product"); // old ?product= popup links
    if (legacy && !productIdFromPath(window.location.pathname)) {
      navigate(`/product/${encodeURIComponent(legacy)}`, { replace: true });
    }
  }, [navigate]);

  // Back to a list already seen (flag "livelyMotion"): the saved scroll is put back before the first paint, and while it settles
  // (data-restoring on the root, see storefront.scss) nothing on the page plays its entrance again. A timer, and the effect's own
  // cleanup, always take the mark off, so it can never stay set.
  const navType = useNavigationType();
  // marked during render (a child's layout effect runs before this component's, so the end-of-grid note could not see it otherwise);
  // once per location, and the effect below always clears it
  const restoreSeen = useRef<string | null>(null);
  if (restoreSeen.current !== location.key) {
    restoreSeen.current = location.key;
    if (isOn("livelyMotion") && !productId && navType === "POP" && scrollMemory.has(location.key)) setRestoring(true);
  }
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !isOn("livelyMotion") || productId || navType !== "POP" || !scrollMemory.has(location.key)) return;
    root.setAttribute("data-restoring", "");
    setRestoring(true);
    window.scrollTo({ top: scrollMemory.get(location.key)?.y ?? 0, behavior: "instant" });
    const timer = window.setTimeout(() => {
      root.removeAttribute("data-restoring");
      setRestoring(false);
    }, RESTORE_MS);
    return () => {
      window.clearTimeout(timer);
      root.removeAttribute("data-restoring");
      setRestoring(false);
    };
  }, [location.key, productId, navType, scrollMemory]);

  useEffect(() => {
    // a new address scrolls by its own rules; the grid's same-place restore must not undo them
    keyChangedAt.current = Date.now();
    pageScrollAt.current = 0;
    hold.current = null;
    const sameEntry = landedKey.current === location.key;
    landedKey.current = location.key;
    // The product page puts the product's full link in the address once it has loaded (ProductPage.tsx): still the same page, which the
    // visitor may have scrolled by then, so it stays where it is.
    const product = productId?.toLowerCase() ?? null;
    const sameProduct = navType === "REPLACE" && landedProduct.current === product;
    landedProduct.current = product;
    if (productId) {
      // a product opens at its top, unless the link names a place on it (#reviews, from the email that asks for one)
      const target = hashTarget(location.hash);
      if (target && location.hash === window.location.hash) {
        const place = productId + location.hash;
        // the address only got the product's own name (ProductPage.tsx): a visitor who has moved on since is left where they are
        if (navType === "REPLACE" && productHold.current?.place === place && productHold.current.over) return;
        const release = holdHash(target);
        return () => {
          productHold.current = { place, over: !holding() };
          release();
        };
      }
      if (!sameProduct) window.scrollTo(0, 0);
      return;
    }
    // Back to where the visitor was, and a link to a place on the page (/#events, from another page or this one), are held there while
    // the page fills in (placeHold.ts): one early scroll landed at the top or short of it, as the rows arrived above it. Back wins over
    // the address's own #place, except when only the #place changed (a jump on this page keeps its history entry).
    const place = sameEntry ? undefined : scrollMemory.get(location.key);
    if (place) return holdPlace(place);
    // (a jump on this page is already held from its hashchange; by the time React draws it the visitor may have jumped on again).
    // A hash that cannot be decoded is no hash: the page starts at the top.
    const target = hashTarget(location.hash);
    if (target && location.hash === window.location.hash) return holdHash(target);
    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, 0)));
  }, [location.key, location.hash, productId, navType, scrollMemory]);

  const openProduct = useCallback(
    (p: Product) => {
      scrollMemory.set(location.key, placeNow(productPath(p)));
      const open = () => navigate(productPath(p), { state: { product: p } });
      // A link on a card starts its own photo transition (ProductLink) and gets here inside it. Anything else that opens a product
      // (a search suggestion, a cart pick) travels from the picture that was just pressed, if there is one.
      if (!livelyOn() || productId || inPageTransition() || isOpeningPage()) {
        open();
        return;
      }
      const press = lastPress.current;
      const row = press && performance.now() - press.at < 800 ? press.el.closest(".sf-suggest__item, .sf-pick") : null;
      void runPhotoTransition(
        open,
        () => window.location.pathname === productPath(p) && !!document.querySelector(".sf-pp__main") && mainPhotoReady(),
        row?.querySelector<HTMLElement>("img") ?? null,
      );
    },
    [navigate, location.key, scrollMemory, productId],
  );
  /** Go to a shop address (a section, category or series page), remembering where we were for Back. */
  const go = (path: string) => {
    // the same page with another search or price range is another list, not another page
    if (path.replace(/[?#].*$/, "") === location.pathname) sayResults();
    if (location.pathname + location.search === path) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    scrollMemory.set(location.key, placeNow());
    navigate(path);
  };

  const home = store.home;
  // Category tree + counts come from the server (counts include subcategories).
  const tree = useMemo(() => buildTree(home?.categories ?? []), [home?.categories]);

  // The address decides which section, category or series the shop shows (each has its own page for search engines).
  const landing = useMemo(() => (productId ? null : landingFromPath(location.pathname)), [productId, location.pathname]);
  const landingCategory = landing?.kind === "category" ? categoryBySlug(tree, landing.slug) : null;
  // The wishlist has its address too (/?wishlist=1), so the heart opens it from any page and Back and a reload keep it. It is the whole
  // saved list: a search or price beside it in the address is not read.
  const wishOnly = !productId && !landing && isWishlistSearch(location.search);
  // A search lives in the address (/?q=miku), so it can be shared, bookmarked and undone with Back.
  const urlQuery = productId || landing || wishOnly ? "" : (new URLSearchParams(location.search).get("q") ?? "").trim().slice(0, 100);
  const urlSeries = productId || landing || wishOnly ? null : seriesOfSearch(urlQuery, new URLSearchParams(location.search));
  const urlPrice = productId || landing || wishOnly ? null : priceOfAddress(new URLSearchParams(location.search));
  useEffect(() => {
    if (productId) return;
    // a home page price entry is only on at its own address; a range picked in the sidebar stays, as before
    setFilters((f) => ({ ...f, price: urlPrice?.name ?? (priceEntryNamed(f.price) ? "Any" : f.price) }));
    if (landing?.kind === "section")
      setFilters((f) => ({ ...f, nav: landing.nav, category: ALL, categoryId: null, query: "", series: null }));
    else if (landing?.kind === "series")
      setFilters((f) => ({ ...f, nav: "Home", category: ALL, categoryId: null, query: "", series: landing.slug }));
    else if (landing?.kind === "category") {
      if (landingCategory)
        setFilters((f) => ({ ...f, nav: "Category", category: ALL, categoryId: landingCategory.id, query: "", series: null }));
    } else {
      setDraftQuery(urlQuery);
      setFilters((f) => ({
        ...f,
        nav: "Home",
        category: f.categoryId ? ALL : f.category,
        categoryId: null,
        query: urlQuery,
        series: urlSeries,
      }));
    }
  }, [productId, landing, landingCategory, urlQuery, urlSeries, urlPrice]);

  const facets = store.facets;
  // the wishlist shows every saved item, sold ones included, whatever the shop's filters are; only the chosen order applies
  const wishFilters = useMemo<Filters>(() => ({ ...NO_FILTERS, sort: filters.sort }), [filters.sort]);
  const results = useProducts(wishOnly ? wishFilters : filters, wishOnly ? wishlist.list : null);
  /** The saved list itself is still on its way from the account (also when it is asked for again), so nothing can be said about it yet. */
  const wishWaiting = wishOnly && (!wishlist.loaded || wishlist.loading);

  // Nothing to buy here: the pieces may all have sold, which the shop hides unless asked. Not on the Sale and Pre-Orders pages, which say
  // why they are empty, nor once the shopper has changed the availability boxes.
  const sold = useSoldCount(
    filters,
    !productId &&
      !wishOnly &&
      !results.loading &&
      !results.error &&
      results.items.length === 0 &&
      filters.nav !== "Sale" &&
      filters.nav !== "Pre-Orders" &&
      AVAIL.every((a) => filters.avail[a.name] === DEFAULT_AVAIL[a.name]),
  );

  // a list the shopper asked for (a search, a filter, the sort, the wishlist) is said once it is there; a change of page is not said
  // here (RouteAnnouncer.tsx)
  const sayResults = useResultsNews({
    question: JSON.stringify([wishOnly, wishOnly ? wishFilters : filters]),
    loading: results.loading || wishWaiting || sold.loading,
    hidden: !!productId,
    news: {
      query: filters.query,
      wishOnly,
      total: results.total,
      closeMatches: results.closeMatches,
      failed: !!results.error || (wishOnly && !results.items.length && !!wishlist.error),
      sold: sold.count,
      saved: wishlist.count,
    },
    say,
  });

  // the server's own name for the series, there even when every piece has sold; the last list stays on screen while a new one loads,
  // so its name counts only for this address
  const seriesNames =
    landing?.kind === "series" && results.seriesNames && slugify(results.seriesNames.name) === landing.slug ? results.seriesNames : null;
  const seriesName =
    landing?.kind === "series"
      ? (seriesNames?.name ??
        results.items.find((p) => p.series && slugify(p.series) === landing.slug)?.series ??
        titleFromSlug(landing.slug))
      : null;
  const page =
    landing?.kind === "section"
      ? sectionCopy(landing.nav)
      : landing?.kind === "category"
        ? landingCategory
          ? categoryCopy(tree, landingCategory.id)
          : null
        : landing?.kind === "series"
          ? seriesCopy(seriesName!, landing.slug, seriesNames?.japanese)
          : urlPrice
            ? priceCopy(urlPrice)
            : null;
  const intro = homeCopy();
  // An address the shop has no page for (a mistyped link, an old category): the shop is shown with a note, and search engines are told
  // not to index it, so it can't sit in Google as a copy of the home page. Netlify answers every address with the app, so this is the 404.
  const bare = location.pathname.replace(/\.html$/, "").replace(/\/+$/, "") || "/";
  const notFound =
    !productId &&
    ((!landing && !["/", "/shop", "/index"].includes(bare)) || (landing?.kind === "category" && tree.flat.length > 0 && !landingCategory));
  useDocumentHead({
    enabled: !productId,
    title: notFound
      ? "Page not found | Spin Hobby"
      : wishOnly
        ? "Your wishlist | Spin Hobby"
        : urlQuery
          ? `Search: ${urlQuery} | Spin Hobby`
          : (page?.title ?? intro.title),
    description: page?.description ?? intro.description,
    path: notFound ? bare : page ? (page.canonical ?? page.crumbs[page.crumbs.length - 1].path) : "/",
    jsonLd: page && !notFound ? breadcrumbJsonLd(page.crumbs) : null,
    noindex: notFound || wishOnly || !!urlQuery || !!urlPrice, // the wishlist, searches and price ranges are for shoppers, not search engines
  });

  // Same split as the Events page: what's coming up, then the events of the last twelve months (newest first), to show how many
  // cons we go to (user, 2026-11-20). `pastWhen` says when ("in 2026"), so the proof stays, and stays true, after New Year.
  const { events } = useEvents();
  const { upcomingEvents, pastEvents, pastWhen } = useMemo(() => {
    const recent = recentPastEvents(events);
    return {
      upcomingEvents: events.filter((e) => !isPastEvent(e)).slice(0, 8),
      pastEvents: recent.events,
      pastWhen: recent.label,
    };
  }, [events]);
  const scrollShop = useCallback(() => {
    pageScrollAt.current = Date.now();
    if (hold.current) hold.current.moved = true;
    window.setTimeout(() => {
      revealLazyBlocks(); // flag "lazyRows": the rows on the way are drawn first, so the jump lands on the grid
      const el = shopRef.current;
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 130, behavior: "smooth" });
    }, 30);
  }, []);

  /** Open the page of a tab, or of a link to the same page. */
  const openTab = (path: string) => go(path);
  const setNav = (nav: NavKey) => openTab(sectionPath(nav));
  /** value: ALL, "id:<shop category id>", or a Square category name (flat fallback). */
  const setCategory = (value: string) => {
    setFiltersOpen(false);
    const id = value.startsWith("id:") ? value.slice(3) : null;
    if (id) {
      go(categoryPath(tree, id));
      return;
    }
    if (value === ALL) {
      go("/");
      return;
    }
    sayResults();
    if (productId || wishOnly) go("/"); // a category without a page of its own is shown on the shop's page
    setFilters((f) => ({ ...f, category: value, categoryId: null, nav: "Category" }));
    scrollShop();
  };
  /** Show the results for a search (or the whole shop for an empty one). A new search is a new Back step; a retyped one isn't. */
  const search = (text: string) => {
    const q = text.trim().slice(0, 100);
    rememberSearch(q);
    const path = q ? `/?q=${encodeURIComponent(q)}` : "/";
    if (path !== location.pathname + location.search) {
      scrollMemory.set(location.key, placeNow());
      if (q || location.pathname === "/") sayResults();
      // the wishlist has no search in its filters: put there now, the new list is asked for and said once, not after the whole shop's
      if (wishOnly) setFilters((f) => ({ ...f, query: q, series: null }));
      navigate(path, { replace: !!urlQuery && !!q });
    }
    if (q) scrollShop();
  };
  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    search(draftQuery);
  };
  const clearFilters = () => {
    if (location.pathname === "/") sayResults();
    setDraftQuery("");
    setFilters((f) => ({
      ...f,
      nav: "Home",
      category: ALL,
      categoryId: null,
      avail: DEFAULT_AVAIL,
      price: "Any",
      query: "",
      series: null,
      sort: isOn("mixedGrid") ? "mixed" : f.sort,
    }));
    if (location.pathname !== "/" || location.search) go("/");
  };

  const priceEntry = priceEntryNamed(filters.price);
  /** A range picked in the sidebar. On a price entry's page it takes the place of the entry, so it leaves that address too. */
  const pickPrice = (price: Filters["price"]) => {
    sayResults();
    setFilters((f) => ({ ...f, price }));
    if (!priceEntry || price === priceEntry.name) return;
    go(price === "Any" ? "/" : "/#shop"); // the results are below the home page's rows
  };

  const hasTree = tree.flat.length > 0;
  const categoryTotals = useMemo(() => new Map((facets?.shopCategories ?? []).map((c) => [c.id, c.total])), [facets]);
  const categories = useMemo(() => (facets?.categories ?? []).map((c) => [c.name, c.count] as [string, number]), [facets]);
  const availCounts: Record<string, number> = {
    "In stock": facets?.status.in ?? 0,
    "Pre-order": facets?.status.pre ?? 0,
    "Sold out": facets?.status.out ?? 0,
  };

  const isHome =
    filters.nav === "Home" &&
    filters.category === ALL &&
    !filters.categoryId &&
    !filters.query.trim() &&
    !filters.series &&
    !priceEntry &&
    !wishOnly;
  const hasFilters =
    filters.price !== "Any" ||
    AVAIL.some((a) => filters.avail[a.name] !== DEFAULT_AVAIL[a.name]) ||
    filters.category !== ALL ||
    !!filters.categoryId;

  // the blocks as they stand on the page: which row keeps a product that is in two of them goes by this order
  const sections = useMemo(() => (isHome ? homeSections(layout.sections) : layout.sections), [isHome, layout.sections]);
  const rows = useHomeRows(isHome && !productId, home, sections);
  const { preorders, ranking, arrived } = rows;
  const closingSoon = home?.promos?.closingSoon ?? 0;
  const maxOff = home?.promos?.maxDiscountPct ?? 0;
  const storeEmpty = facets !== null && facets.total === 0;
  // Sale and Pre-Orders lead to empty pages while nothing is on sale or open for pre-order, so their menu tab and the links to them
  // are hidden while the shop's own counts say so (none on sale: the home promos; no pre-orders: the facets), and come back by
  // themselves when items exist. Before the counts arrive, the last ones seen on this device decide, so a return visit doesn't show
  // a tab and then take it away. The section's own address keeps working (its page says why it is empty), and so does its tab there.
  const [lastEmptyNav, setLastEmptyNav] = useLocalState<NavKey[]>("sf-empty-sections", []);
  const emptyNav = useMemo<NavKey[] | null>(() => {
    if (!home || !facets) return null;
    return [
      ...(facets.status.pre === 0 ? (["Pre-Orders"] as const) : []),
      ...(home.promos && home.promos.maxDiscountPct === 0 ? (["Sale"] as const) : []),
    ];
  }, [home, facets]);
  useEffect(() => {
    if (emptyNav) setLastEmptyNav(emptyNav);
  }, [emptyNav, setLastEmptyNav]);
  const navShown = (n: NavKey) => filters.nav === n || !(emptyNav ?? lastEmptyNav).includes(n);
  // flag categoryTabs: the entries from the shop's category list, remembered on this device in the same way until the list arrives; when it
  // can't be loaded, only the fixed ones show. An older API sends no buyable counts, so no category has an entry then.
  const [lastCategoryTabs, setLastCategoryTabs] = useLocalState<CategoryTab[]>("sf-category-tabs", []);
  const loadedCategoryTabs = useMemo(() => {
    if (!isOn("categoryTabs")) return null;
    const buyable = facets && new Map((facets.shopCategories ?? []).map((c) => [c.id, c.buyable ?? 0]));
    return categoryTabs(tree, buyable);
  }, [tree, facets]);
  useEffect(() => {
    if (loadedCategoryTabs) setLastCategoryTabs(loadedCategoryTabs);
  }, [loadedCategoryTabs, setLastCategoryTabs]);
  const shownCategoryTabs = isOn("categoryTabs") ? (loadedCategoryTabs ?? (store.error ? [] : lastCategoryTabs)) : [];

  /** "Buy now": checkout for just this item; the cart stays as it is for later. */
  const buyNow = (p: Product, qty = 1) => {
    startBuyNow(p, qty);
    navigate(BUY_NOW_PATH);
  };

  const actions: CardActions = {
    currency,
    inCart: (p) => cart.has(p.variationId),
    wished: (p) => wishlist.ids.has(p.id),
    onAdd: (p) => {
      if (normalizeStatus(p.status) === "out") {
        setNotify(p);
        return;
      }
      // the cart caps a line at purchaseCap (most stock is one of a kind): a line already full gains nothing, so say that instead
      const held = cart.lines.find((l) => l.variationId === p.variationId)?.quantity ?? 0;
      if (held >= purchaseCap(p)) {
        flash(`Already in your cart: ${p.name}.`);
        return;
      }
      addToCart(p);
      const count = cart.count + 1;
      say(
        `${p.status === "pre" ? "Pre-order added" : "Added"}: ${p.name}. Cart: ${count} ${count === 1 ? "item" : "items"}, ${price(cart.subtotal + p.priceCents, currency)}.`,
      );
      showToast(
        addedToast(
          p.status === "pre" ? "Pre-order added to cart" : "Added to cart",
          cart.subtotal,
          cart.subtotal + p.priceCents,
          currency,
          () => setCartOpen(true),
          p.status === "pre" ? "Pre-order on your shelf." : undefined,
        ),
      );
    },
    onBuyNow: (p) => buyNow(p),
    onViewCart: () => setCartOpen(true),
    onNotify: setNotify,
    onWish: wishlist.toggle,
    onOpen: openProduct,
  };

  const popularSeries = useMemo(() => {
    const seen = new Map<string, number>();
    for (const p of [...(home?.ranking ?? []), ...(home?.preorders ?? []), ...(home?.newInStock ?? []), ...(home?.featuredItems ?? [])]) {
      if (p.series) seen.set(p.series, (seen.get(p.series) ?? 0) + 1);
    }
    return [...seen.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([name]) => name);
  }, [home]);

  // the grid's heading carries the live count (so the separate "to buy today" line is hidden then)
  const mixedCount =
    isOn("mixedGrid") &&
    isOn("homeCounts") &&
    isHome &&
    !!home &&
    filters.sort === "mixed" &&
    isPlainHome(filters) &&
    typeof home?.buyableCount === "number" &&
    home.buyableCount > 0
      ? home.buyableCount
      : 0;
  // flag varietyWall: the wall under the banner and the grid's first two automatic pages, on the plain home page only (the mixed order)
  const wallOn = isOn("varietyWall") && isOn("mixedGrid") && isHome && filters.sort === "mixed" && isPlainHome(filters);
  const moreRef = useRef<HTMLDivElement>(null);
  const autoLoads = useRef(0);
  const { cursor, loading: listLoading, loadingMore, error: listError, moreError, loadMore } = results;
  useEffect(() => {
    if (!wallOn) {
      autoLoads.current = 0;
      return;
    }
    const el = moreRef.current;
    const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!el || saver || !cursor || listLoading || loadingMore || listError || moreError || autoLoads.current >= 2) return;
    if (typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(
      (seen) => {
        if (!seen.some((e) => e.isIntersecting)) return;
        watch.disconnect();
        autoLoads.current++;
        loadMore();
      },
      { rootMargin: "600px 0px" },
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [wallOn, cursor, listLoading, loadingMore, listError, moreError, loadMore]);
  const shopTitle = wishOnly
    ? "Your wishlist"
    : filters.categoryId
      ? tree.path(filters.categoryId).join(" › ")
      : filters.category !== ALL
        ? filters.category
        : filters.query.trim()
          ? `Results for “${filters.query.trim()}”`
          : filters.nav === "Home"
            ? mixedCount
              ? `${mixedCount} to buy today`
              : "All products"
            : filters.nav;

  // Motion: the section underline glides to the chosen tab; a new page fades up (a whole product page, or only the shop column
  // when the address changes inside the shop, so the sidebar stays put).
  const activeNav = !wishOnly && !productId && !filters.query && !filters.series && !priceEntry ? filters.nav : null;
  const categoryTabPath =
    isOn("categoryTabs") && activeNav === "Category" ? tabPathOfCategory(shownCategoryTabs, tree, filters.categoryId) : undefined;
  // (placed again when the tabs move in or out of the header: they are a new element then; and when the category tabs change)
  const navInd = useSlidingIndicator<HTMLElement>(
    `${activeNav}|${phoneHeader}|${categoryTabPath}|${shownCategoryTabs.map((tab) => tab.name).join()}`,
  );
  // Grid / Compact: a pill that glides between the two (flag "livelyMotion"; without it the chosen button keeps its own fill)
  const segInd = useSlidingIndicator<HTMLDivElement>(`${view}|${location.pathname}`, "x", true, isOn("livelyMotion"));
  const segPill = isOn("livelyMotion");
  const pageRef = useEnterAnimation<HTMLDivElement>(productId ?? "shop");
  const mainRef = useEnterAnimation<HTMLElement>(location.pathname, 0); // a fade only: the titles bring their own rise
  // Changing tab, category, search or wishlist: the old products fade out, then the new ones rise in one after another.
  // A product page is not another list: the list's name stays as it was, so Back from a product finds the list as it was left.
  const listKey = useRef("");
  if (!productId) listKey.current = `${location.pathname}|${wishOnly}|${filters.query}|${filters.series}|${priceEntry?.slug}`;
  const swap = useContentSwap(listKey.current, results.items);
  // The old list is only hidden while its replacement is really on the way. A list kept from before (Back, Forward) is
  // there at once, and hiding it then would leave an empty space until the swap gave up waiting.
  const swapping = swap.phase !== "shown" && results.loading;
  const lively = isOn("livelyMotion");
  const listMotion = `ui-stagger ${swapping ? "ui-leaving" : results.loading ? "is-refreshing" : ""}`;
  // flag "livelyMotion": while the list is swapped the box keeps its height (so the page and the finger stay where they are), only
  // cards that were not on screen yet come in (counted from 0, one after another), and Show more appends skeleton cards
  const swapBox = useRef<HTMLDivElement | null>(null);
  const [keep, setKeep] = useState<number | null>(null);
  const swapBusy = lively && (swapping || (results.loading && results.items.length > 0));
  const wasBusy = useRef(false);
  // where the page was when the swap began, so the new list comes in at the same place (the browser's scroll anchoring would otherwise
  // pick a new anchor when the old cards go). `moved` is set by the shopper's own wheel, finger, keys or scrollbar during the swap.
  useLayoutEffect(() => {
    if (swapBusy && !wasBusy.current) {
      const h = swapBox.current?.offsetHeight;
      if (h) setKeep(Math.round(h));
      const now = Date.now();
      const elsewhere = now - keyChangedAt.current < 1500 || now - pageScrollAt.current < 2000;
      hold.current = elsewhere ? null : { y: window.scrollY, key: location.key, moved: false };
    } else if (!swapBusy && wasBusy.current) {
      const was = hold.current;
      hold.current = null;
      // reading scrollY first lets the browser finish its own adjustment; then the old place is put back once, if the list is long enough
      if (
        was &&
        lively &&
        !was.moved &&
        was.key === location.key &&
        Date.now() - pageScrollAt.current > 2000 &&
        Math.abs(window.scrollY - was.y) > 2
      ) {
        const room = document.documentElement.scrollHeight - window.innerHeight;
        if (room >= was.y) window.scrollTo({ top: was.y, behavior: "instant" });
      }
    }
    wasBusy.current = swapBusy;
  }, [swapBusy, lively, location.key]);
  useEffect(() => {
    if (!swapBusy) return;
    const moved = () => {
      if (hold.current) hold.current.moved = true;
    };
    const events = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    for (const e of events) window.addEventListener(e, moved, { passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, moved);
    };
  }, [swapBusy]);
  useEffect(() => {
    if (keep === null) return;
    // the height is let go 300 ms after the new list is there, and in any case after 6 s
    const t = window.setTimeout(() => setKeep(null), swapBusy ? 6000 : 300);
    return () => window.clearTimeout(t);
  }, [keep, swapBusy]);
  // each card keeps the place it cardPlaces in (--n), so a later render never changes the delay of one that is still coming in
  const cardPlaces = useRef<{ round: number; at: Map<string, number> }>({ round: -1, at: new Map() });
  let arriving = 0;
  const known = cardPlaces.current.round === swap.round ? cardPlaces.current.at : null;
  const enterOf = (id: string) => (!lively ? undefined : (known?.get(id) ?? arriving++));
  useLayoutEffect(() => {
    if (!lively) return;
    const at = cardPlaces.current.round === swap.round ? cardPlaces.current.at : new Map<string, number>();
    let next = 0;
    for (const x of results.items) if (!at.has(x.id)) at.set(x.id, next++);
    cardPlaces.current = { round: swap.round, at };
  });
  const swapProps = lively
    ? {
        ref: swapBox,
        style: keep ? ({ "--keep": `${keep}px` } as CSSProperties) : undefined,
        "data-keep": keep ? "" : undefined,
      }
    : {};
  // the sidebar scrolls without a bar; its edges fade while there is more
  const fadeRef = useScrollFade<HTMLElement>();
  // on phones the sidebar is a sheet over the page: a modal while it is open (focus in, Tab inside, Escape, focus back to Filters)
  const sheetRef = useRef<HTMLElement | null>(null);
  const sheetBackdrop = useRef<HTMLDivElement>(null);
  const sidebarRef = useCallback(
    (el: HTMLElement | null) => {
      sheetRef.current = el;
      fadeRef(el);
    },
    [fadeRef],
  );
  useModalFocus(sheetRef, { open: filtersOpen, onClose: () => setFiltersOpen(false), keep: [sheetBackdrop] });
  useCloseWhenDocked(sheetRef, filtersOpen, () => setFiltersOpen(false));

  // The homepage blocks, in the order and with the visibility the owner chose (Admin > Homepage > Page layout).
  const homeReady = isHome && !!home;
  // the home rows are still loading and some of them sit above the grid (unless the owner put the grid first)
  const homeWaiting = isHome && !home && !store.error && layout.sections.find((s) => s.visible)?.id !== "shop";
  const heroAds = home ? bannerAds(home.slides, home.newInStock) : [];
  // the banner (BannerAds) carries the home page's h1, so it only exists with ads and the hero block shown
  const heroHasH1 = homeReady && heroAds.length > 0 && layout.sections.some((s) => s.id === "hero" && s.visible);
  // the home page promotes Discord once: beside the banner while nothing is on sale (HeroRow), otherwise in the sidebar. Until the home
  // page's data says which, neither shows.
  const sidebarDiscord = !isHome || (home ? !(heroHasH1 && maxOff === 0) : !!store.error);
  // flag "lazyRows": every block is in a LazyBlock, the first one in Page layout included (it never waits), so a block is the same
  // kind of element whatever loads and whichever block is first (the saved layout and the shop's own can differ on a first visit), and
  // no block, the product grid above all, is ever drawn twice. They wait only on the plain home page, and not on the way to a place on it
  // (a link to #events, Back to where the visitor was): there the page is drawn whole, as without the flag.
  const lazyRows = isOn("lazyRows");
  // once the whole page was asked for (first Tab, find, a jump), it stays drawn whole only until the visitor leaves home
  const onHome = isHome && !productId;
  useEffect(() => (lazyRows && onHome ? waitAgain : undefined), [lazyRows, onHome]);
  // a jump to another #place on the home page is held there from the moment the address changes (placeHold.ts)
  useEffect(() => (onHome ? followHashJumps() : undefined), [onHome]);
  /** Counts which block a product was opened from. An address without a page, or one whose category is still loading, shows the home
   *  blocks too but is not the home page. The left and middle buttons open a link; the right one does not. */
  const countHomeClick = (e: React.MouseEvent) => {
    if (!onHome || landing || notFound || e.button > 1) return;
    const click = homeClickOf(e.target);
    if (click) track(click);
  };
  const lazyWait = isHome && !location.hash && !(navType === "POP" && scrollMemory.has(location.key));
  const eventsBand = isHome && isOn("eventsBand");
  // the band and the events block of the other pages are two elements, so going to a category does not move the grid's own element
  const blockKey = (id: LayoutSection) => (id === "events" && eventsBand ? "eventsBand" : id);
  const firstBlock = sections.find((s) => s.visible)?.id;
  const firstHeld = rows.waiting ? heldFrom(sections) : -1;
  // flag "denseHome": the banner above the category panel, as wide as the page; not while the page has a message to show first
  const canTop = useBannerOnTop(layout.sections, home ? heroAds : undefined);
  const onTop = canTop && isHome && !notFound && !store.error;
  const cloverShown = useCloverShown();
  const banner = homeReady && home && (
    <HeroRow
      heading={intro.h1}
      slides={heroAds}
      currency={currency}
      closingSoon={closingSoon}
      maxOff={maxOff}
      onPreorders={navShown("Pre-Orders") ? () => setNav("Pre-Orders") : undefined}
      onSale={() => setNav("Sale")}
    />
  );
  // `ready`: the page's data is here, so the photos may show; before that the wall only holds its place
  const wall = (ready: boolean) =>
    wallOn &&
    !results.error && (
      <VarietyWall
        items={ready ? results.items : []}
        count={isOn("homeCounts") && typeof home?.buyableCount === "number" ? home.buyableCount : 0}
        currency={currency}
        a={actions}
        waiting={!ready || (results.loading && results.items.length === 0)}
      />
    );
  const blocks: Record<LayoutSection, React.ReactNode> = {
    // with the banner on top, the wall stays beside the panel, except in Clover, whose banner and wall share one field
    hero: onTop
      ? homeReady && !cloverShown && wall(true)
      : homeReady && (
          <Opening on={isOn("cloverTheme")}>
            {banner}
            {wall(true)}
          </Opening>
        ),
    trust: homeReady && <TrustStrip events={pastEvents.length} when={pastWhen} />,
    preorders: homeReady && preorders.length > 0 && (
      // few pre-orders: the email box sits beside the cards, not under a mostly empty row (storefront.scss "sf-preorders")
      <section className="sf-preorders" data-few={preorders.length <= 3 ? preorders.length : undefined} aria-labelledby="pre-title">
        <div className="sf-section-head">
          <h2 id="pre-title" className="sh-display">
            New pre-orders <span className="sf-jp">予約受付中</span>
          </h2>
          <button type="button" className="sf-link" onClick={() => setNav("Pre-Orders")}>
            See all →
          </button>
        </div>
        <ScrollRow className="sf-pre-row" label="New pre-orders">
          {preorders.map((p) => (
            <PreorderCard key={p.id} p={p} a={actions} />
          ))}
        </ScrollRow>
        {/* one or two pre-orders leave room beside them: what a pre-order means here, in the shop's own words elsewhere
            (the product page, Support), and the way to the rest */}
        {preorders.length <= 2 && (
          <div className="sf-preorders__how">
            <b>How pre-orders work</b>
            <ol>
              <li>Reserve it today. You are charged when you check out.</li>
              <li>The maker sets the release date, and it can move.</li>
              <li>It ships the day it reaches us, and we email you when it is on its way.</li>
            </ol>
            <div className="sf-preorders__links">
              <button type="button" className="sf-link" onClick={() => setNav("Pre-Orders")}>
                See all pre-orders →
              </button>
              <Link to="/support#preorders" className="sf-link">
                Pre-order policy →
              </Link>
            </div>
          </div>
        )}
        <PreorderDigestBox email={auth.email} />
      </section>
    ),
    lists: homeReady && (ranking.length > 0 || arrived.length > 0) && (
      <section className="sf-duo">
        {ranking.length > 0 && (
          <div className="sf-panel sf-list-card" data-list="ranking">
            <div className="sf-list-card__head">
              <h2 className="sh-display">Weekly ranking</h2>
              <span className="sf-muted sf-small">Updated Mondays</span>
            </div>
            {ranking.map((p, i) => (
              <MiniRow key={p.id} p={p} a={actions} rank={p.rank ?? i + 1} />
            ))}
          </div>
        )}
        {arrived.length > 0 && (
          <div className="sf-panel sf-list-card" data-list="arrived">
            <div className="sf-list-card__head">
              <h2 className="sh-display">Just arrived</h2>
              <span className="sf-muted sf-small">Ready to ship</span>
            </div>
            {arrived.map((p) => (
              <MiniRow key={p.id} p={p} a={actions} quickAdd />
            ))}
          </div>
        )}
      </section>
    ),
    recent: homeReady && <RecentlyViewed a={actions} />,
    under35: homeReady && isOn("under35") && <Under35 a={actions} items={rows.under35} />,
    fresh: homeReady && isOn("freshRow") && <Fresh a={actions} items={rows.fresh} wide={rows.freshWide} onOpen={go} />,
    series: homeReady && (!!home?.topSeries?.length || isOn("priceEntries")) && (
      <>
        <SeriesTiles series={home?.topSeries ?? []} hrefFor={seriesPath} onOpen={(name) => go(seriesPath(name))} />
        {isOn("priceEntries") && <PriceEntries onOpen={go} />}
      </>
    ),
    sold: homeReady && !!home?.recentlySold?.length && <RecentlySold items={home.recentlySold} onOpen={openProduct} />,
    shop: (
      <section id="shop" ref={shopRef} className="sf-shop" aria-labelledby="shop-title">
        <div className="sf-shop__head">
          {homeReady &&
            isOn("homeCounts") &&
            typeof home?.buyableCount === "number" &&
            home.buyableCount > 0 &&
            (!mixedCount ? (
              <p className="sf-buycount">
                <b>{home.buyableCount}</b> to buy today
              </p>
            ) : lively ? (
              // keeps the line's height while the heading shows the number, so picking a sort does not push the cards down
              <p className="sf-buycount sf-buycount--slot" aria-hidden="true">
                &nbsp;
              </p>
            ) : null)}
          <h2 key={shopTitle} id="shop-title" className={`sh-display ui-title-in${mixedCount ? " sf-shop__title--long" : ""}`}>
            <span className={page && !wishOnly && !filters.query ? "sh-visually-hidden" : ""}>
              {page && !wishOnly ? `Shop ${page.h1.toLowerCase()}` : shopTitle}
            </span>{" "}
            <span key={results.loading ? "" : results.total} className="sf-count">
              {results.loading || wishWaiting || mixedCount ? "" : `${results.total} item${results.total === 1 ? "" : "s"}`}
            </span>
          </h2>
          {!!filters.query.trim() && !!results.understood?.length && (
            <p className="sf-understood">
              Showing{" "}
              {results.understood.map((u) => (
                <span key={u} className="sf-understood__chip">
                  {u}
                </span>
              ))}{" "}
              from your search
            </p>
          )}
          {!!filters.query.trim() && results.closeMatches && !results.loading && (
            <p className="sf-understood">
              Nothing matched exactly, so these are close spellings.
              {results.didYouMean && (
                <>
                  {" "}
                  Search for{" "}
                  <button type="button" className="sf-understood__fix" onClick={() => search(results.didYouMean ?? "")}>
                    {results.didYouMean}
                  </button>
                  ?
                </>
              )}
            </p>
          )}
          {isOn("searchSeries") &&
            !!filters.query.trim() &&
            !wishOnly &&
            !results.loading &&
            !results.error &&
            (!!filters.series || results.items.length > 0) && (
              <SearchSeries
                query={filters.query}
                matches={filters.series ? undefined : results.seriesMatches}
                narrowed={
                  filters.series
                    ? (results.items.find((p) => p.series && slugify(p.series) === filters.series)?.series ?? titleFromSlug(filters.series))
                    : null
                }
                onOpen={(path) => {
                  go(path);
                  scrollShop();
                }}
              />
            )}
          <div className="sf-shop__tools">
            {!wishOnly && (
              <button
                type="button"
                className={`sf-filter-btn${isOn("denseHome") ? " sf-filter-btn--long" : ""}`}
                onClick={() => setFiltersOpen(true)}
              >
                {FILTERS_LABEL}
                {hasFilters ? " •" : ""}
              </button>
            )}
            <label className="sf-muted sf-sort-label" htmlFor="sf-sort">
              Sort
            </label>
            <select
              id="sf-sort"
              className="sf-select"
              value={filters.sort}
              onChange={(e) => {
                sayResults();
                setFilters((f) => ({ ...f, sort: e.target.value as ShopSort }));
              }}
            >
              {(isOn("mixedGrid") ? [{ value: "mixed" as ShopSort, label: "Recommended" }, ...SORTS] : SORTS).map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <div
              className="sf-seg"
              role="group"
              aria-label="Layout"
              ref={segPill ? segInd.ref : undefined}
              data-pill={segPill && segInd.style.opacity === 1 ? "on" : undefined}
            >
              {segPill && <span className={`sf-seg__ind ${segInd.ready ? "is-ready" : ""}`} style={segInd.style} aria-hidden />}
              <button
                type="button"
                data-on={view === "grid" ? "true" : undefined}
                className={view === "grid" ? "is-active" : ""}
                aria-pressed={view === "grid"}
                onClick={() => setView("grid")}
                title="Larger cards"
              >
                <ShopIcon name="grid" size={18} />
                <span className="sf-seg__label">Grid</span>
              </button>
              <button
                type="button"
                data-on={view === "compact" ? "true" : undefined}
                className={view === "compact" ? "is-active" : ""}
                aria-pressed={view === "compact"}
                onClick={() => setView("compact")}
                title="Smaller cards, more products per screen"
              >
                <ShopIcon name="gridDense" size={18} />
                <span className="sf-seg__label">Compact</span>
              </button>
            </div>
          </div>
        </div>
        {/* how soon an order leaves the shop: said once for the whole list (the cards no longer repeat it), not on the home page,
            where the row under the banner says it */}
        {!isHome && results.items.length > 0 && (
          <p className="sf-shop__ships">
            <ShopIcon name="truck" size={15} /> Items in stock ship in {handlingLabel()}.
          </p>
        )}

        {((results.loading || wishWaiting || sold.loading) && !results.items.length) || (swapping && swap.phase === "slow") ? (
          <div
            className={`sf-grid ${view === "compact" ? "sf-grid--compact" : ""}`}
            aria-busy="true"
            aria-label="Loading products"
            {...swapProps}
          >
            {Array.from({ length: 10 }, (_, i) => (
              <SkeletonCard key={i} n={lively ? i : undefined} />
            ))}
          </div>
        ) : results.error ? (
          <div className="sf-empty">
            <strong>We couldn't load the shop right now</strong>
            <span>{results.error}</span>
            <button
              type="button"
              className="sh-btn"
              onClick={() => {
                sayResults(true);
                results.retry();
              }}
            >
              Try again
            </button>
          </div>
        ) : storeEmpty ? (
          <div className="sf-empty">
            <img src={MASCOT} alt="" className="sf-empty__mascot" />
            <strong>New stock is on its way</strong>
            <span>Our catalog is syncing from the shop. Come say hi in our Discord community while you wait.</span>
            <a className="sh-btn sh-btn--gold" href={DISCORD_URL} target="_blank" rel="noreferrer">
              Join the Discord
            </a>
          </div>
        ) : sold.count > 0 ? (
          <div className="sf-empty">
            <strong>{sold.count === 1 ? "This piece has sold" : `All ${sold.count} pieces here have sold`}</strong>
            <span>Most of our stock is one of a kind. You can still see them and ask to be told if one comes back.</span>
            <button
              type="button"
              className="sh-btn"
              onClick={() => {
                sayResults();
                setFilters((f) => ({ ...f, avail: { ...f.avail, "Sold out": true } }));
              }}
            >
              Show sold pieces
            </button>
            <button type="button" className="sh-btn sh-btn--ghost" onClick={clearFilters}>
              See the whole shop
            </button>
          </div>
        ) : results.items.length === 0 && filters.query.trim() && !wishOnly ? (
          <SearchEmpty
            query={filters.query.trim()}
            didYouMean={results.didYouMean}
            popular={home?.ranking ?? []}
            a={actions}
            onSearch={(text) => {
              setDraftQuery(text);
              search(text);
            }}
          />
        ) : results.items.length === 0 && !wishOnly && !hasFilters && (filters.nav === "Sale" || filters.nav === "Pre-Orders") ? (
          // a direct visit to Sale or Pre-Orders while it is empty (the menu hides the tab then): why, and where to go instead
          <div className="sf-empty">
            <strong>{filters.nav === "Sale" ? "Nothing is on sale right now" : "No pre-orders are open right now"}</strong>
            <span>
              {filters.nav === "Sale"
                ? "Sales show up here and on the home page when they start. Everything in stock is in the shop today."
                : "New pre-orders open here when makers announce new releases. Everything in stock is in the shop today."}
            </span>
            <button type="button" className="sh-btn" onClick={clearFilters}>
              Shop what's in stock
            </button>
          </div>
        ) : results.items.length === 0 && wishOnly && wishlist.error ? (
          <div className="sf-empty">
            <strong>We couldn't load your wishlist right now</strong>
            <span>{wishlist.error}</span>
            <button
              type="button"
              className="sh-btn"
              onClick={() => {
                sayResults(true);
                wishlist.retry();
              }}
            >
              Try again
            </button>
          </div>
        ) : results.items.length === 0 && wishOnly ? (
          <div className="sf-empty">
            <strong>{wishlist.count ? "Your saved items are no longer in the shop" : "Your wishlist is empty"}</strong>
            <span>
              {wishlist.count
                ? "New stock is added weekly. Tap ♡ on any product to save it here."
                : "Tap ♡ on any product to save it here."}
            </span>
            <button type="button" className="sh-btn sh-btn--ghost" onClick={clearFilters}>
              Browse the shop
            </button>
          </div>
        ) : results.items.length === 0 ? (
          <div className="sf-empty">
            <strong>Nothing matches these filters</strong>
            <span>Try another category or clear filters. New stock is added weekly.</span>
            <button type="button" className="sh-btn sh-btn--ghost" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        ) : view !== "list" ? (
          <div
            key={swap.round}
            className={`sf-grid ${view === "compact" ? "sf-grid--compact" : ""} ${listMotion}`}
            data-batch={lively ? "" : undefined}
            {...swapProps}
          >
            {results.items.map((p) => (
              <ProductCard key={p.id} p={p} a={actions} enter={enterOf(p.id)} />
            ))}
            {lively &&
              results.loadingMore &&
              Array.from({ length: Math.min(10, Math.max(results.total - results.items.length, 6)) }, (_, i) => (
                <SkeletonCard key={`more-${i}`} n={i} />
              ))}
          </div>
        ) : (
          <div key={swap.round} className={`sf-panel sf-list ${listMotion}`} data-batch={lively ? "" : undefined} {...swapProps}>
            {results.items.map((p) => (
              <ProductRow key={p.id} p={p} a={actions} enter={enterOf(p.id)} />
            ))}
          </div>
        )}
        {!results.loading && results.cursor && (
          <div className="sf-more" ref={moreRef}>
            <span className="sf-muted">
              Showing {results.items.length} of {results.total}
            </span>
            {results.moreError && <span role="status">More products couldn't be loaded.</span>}
            {/* flag on: the new cards' places show as skeletons in the grid, the button keeps its words and its focus (aria-disabled
                instead of disabled, so the keyboard stays on it), and a screen reader is told in words */}
            <button
              type="button"
              className="sh-btn sh-btn--ghost"
              onClick={lively && results.loadingMore ? undefined : results.loadMore}
              disabled={lively ? undefined : results.loadingMore}
              aria-disabled={lively && results.loadingMore ? true : undefined}
              aria-busy={lively && results.loadingMore ? true : undefined}
            >
              {results.loadingMore && !(lively && view !== "list") ? "Loading…" : results.moreError ? "Try again" : "Show more"}
            </button>
            {lively && (
              <span className="sh-visually-hidden" role="status">
                {results.loadingMore ? "Loading more products" : ""}
              </span>
            )}
          </div>
        )}
        {lively && !wishOnly && !results.loading && !results.cursor && results.total >= 12 && results.items.length === results.total && (
          <EndOfGrid total={results.total} />
        )}
      </section>
    ),
    about: isHome && (
      <section className="sf-panel sf-about" aria-labelledby="about-shop-title">
        <h2 id="about-shop-title" className="sh-display">
          Your Canadian shop for authentic anime merch
        </h2>
        <p>{intro.intro}</p>
        <div className="sf-about__links">
          <span className="sh-eyebrow">Shop by type</span>
          {SECTIONS.filter((sct) => navShown(sct.nav)).map((sct) => (
            <a
              key={sct.path}
              href={sct.path}
              onClick={(e) => {
                e.preventDefault();
                setNav(sct.nav);
              }}
            >
              {sct.h1}
            </a>
          ))}
          <CategoryTabLinks tabs={shownCategoryTabs} onOpen={openTab} />
        </div>
        {popularSeries.length > 0 && (
          <div className="sf-about__links">
            <span className="sh-eyebrow">Popular series</span>
            {popularSeries.map((name) => (
              <a
                key={name}
                href={seriesPath(name)}
                onClick={(e) => {
                  e.preventDefault();
                  go(seriesPath(name));
                }}
              >
                {name}
              </a>
            ))}
          </div>
        )}
      </section>
    ),
    events: eventsBand ? (
      <EventsBand past={pastEvents.length} when={pastWhen} next={upcomingEvents[0]} />
    ) : (
      <section id="events" className="sf-panel sf-events" aria-labelledby="events-title">
        <div className="sf-events__head">
          <h2 id="events-title" className="sh-display">
            {/* no confirmed event (winter): what is true is where the shop has been, which is the proof it is real */}
            {upcomingEvents.length || !pastEvents.length
              ? "Meet us at the con"
              : `Seen at ${pastEvents.length} convention${pastEvents.length === 1 ? "" : "s"} ${pastWhen}`}
          </h2>
          <Link to="/events" className="sf-events__all">
            See all events →
          </Link>
        </div>
        {upcomingEvents.length ? (
          <div className="sf-events__list">
            {upcomingEvents.map((e, i) => (
              <span key={e.name + e.start} className="sf-event">
                <span className="sf-dot" style={{ background: EVENT_COLORS[i % EVENT_COLORS.length] }} />
                {e.name}
                <span className="sf-muted sf-event__date">{[eventDateShort(e.start, e.end), e.city].filter(Boolean).join(" · ")}</span>
              </span>
            ))}
          </div>
        ) : (
          <p className="sf-events__note">
            {pastEvents.length
              ? "A real shop you can meet in person. The next dates are announced on Discord and Instagram once they are confirmed."
              : "No upcoming events right now. New dates are announced on Discord and Instagram."}
          </p>
        )}
        {pastEvents.length > 0 && (
          <>
            <p className="sf-events__note sf-events__past">
              Where we've been {pastWhen}: {pastEvents.length} event{pastEvents.length === 1 ? "" : "s"}
            </p>
            <div className="sf-events__list">
              {pastEvents.map((e, i) => (
                <span key={e.name + e.start} className="sf-event is-past">
                  <span className="sf-dot" style={{ background: EVENT_COLORS[i % EVENT_COLORS.length] }} />
                  {e.name}
                  <span className="sf-muted sf-event__date">{[eventDateShort(e.start, e.end), e.city].filter(Boolean).join(" · ")}</span>
                </span>
              ))}
            </div>
          </>
        )}
      </section>
    ),
  };

  const navTab = (name: string, path: string, on: boolean, current: "page" | "true" | undefined) => (
    <a
      key={path}
      href={path}
      className={on ? "is-active" : ""}
      data-on={on}
      aria-current={current}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        openTab(path);
      }}
    >
      {name}
    </a>
  );
  // the tabs scroll on small screens; the music buttons sit beside them, outside the scroll, so their glow isn't clipped
  const navRow = (
    <div className="sf-wrap sf-navrow">
      <nav ref={navInd.ref} className="sf-nav" aria-label="Shop sections">
        <span className={`sf-nav__ind ${navInd.ready ? "is-ready" : ""}`} style={navInd.style} aria-hidden />
        {NAV.filter(navShown).map((n) => {
          const holdsCategory = categoryTabPath === sectionPath(n);
          const current = filters.nav === n && !productId ? "page" : holdsCategory ? "true" : undefined;
          return navTab(n, sectionPath(n), activeNav === n || holdsCategory, current);
        })}
        {/* after the fixed tabs, so none of those moves when the category list arrives */}
        {shownCategoryTabs.map((tab) => {
          const on = tab.path === categoryTabPath;
          return navTab(tab.name, tab.path, on, on ? (filters.categoryId === tab.id ? "page" : "true") : undefined);
        })}
      </nav>
      {config?.musicPlaylistId && <ShopPlaylistNav />}
    </div>
  );

  return (
    <div
      ref={rootRef}
      className="sh sf"
      data-motion={isOn("actionMotion") ? "on" : undefined}
      data-lively={isOn("livelyMotion") ? "on" : undefined}
      data-glass={isOn("classicGlass") ? "on" : undefined}
      data-view={view}
      // the currency the shopper picked: Compact cards on a phone drop the "CAD" beside a price, never the "USD" of an estimate
      data-currency={currency}
      data-ready={config ? "" : undefined}
      data-phone-header={phoneHeader ? "" : undefined}
      // the owner's sidebar choice (Admin > Homepage > Page layout) applies to every shop page, the homepage included: without
      // the category bar the homepage looked lopsided (user, 2026-11-14)
      {...layoutAttrs(layout)}
    >
      <a className="sf-skip" href={productId ? "#product" : "#shop"}>
        {productId ? "Skip to product" : "Skip to products"}
      </a>

      {/* Utility bar (the owner can switch it off in Page layout) */}
      {layout.announcementBar && (
        <div className="sf-utility">
          <div className="sf-wrap sf-utility__inner">
            {/* the owner's own message while it is live (Admin > Homepage > Page layout), in place of the free-shipping line */}
            <AnnouncementSlot announcement={isOn("announcement") ? layout.announcement : null}>
              {/* once the cart has something, say how close it is to free shipping (a goal close at hand is motivating) */}
              {phoneHeader && !cart.count ? (
                <ShopFacts />
              ) : (
                <span className="sf-utility__ship" key={cart.count ? (gap ? "gap" : "free") : "none"}>
                  {!offersFreeShipping() ? (
                    <>
                      <span className="sf-gold">●</span> Tracked shipping · Canada &amp; US
                    </>
                  ) : !cart.count ? (
                    <>
                      <span className="sf-gold">●</span> Free shipping <span className="sf-utility__extra">on orders </span>over{" "}
                      {freeShippingLabel()} · Canada &amp; US
                    </>
                  ) : gap ? (
                    <>
                      <span className="sf-gold">●</span> You're <b>{price(gap, currency)}</b> away from free shipping
                    </>
                  ) : (
                    <>
                      <span className="sf-gold">✓</span> Your order ships free
                    </>
                  )}
                </span>
              )}
            </AnnouncementSlot>
            <SponsorBadge sponsor={isOn("sponsorBadge") ? layout.sponsor : null} />
            {/* two site links; eBay, Discord and Instagram are in the footer, so the top of the page stays calm */}
            <div className="sf-utility__links">
              <Link to="/events">Events</Link>
              <Link to="/support">Support</Link>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header
        ref={headerRef}
        className={`sf-header ${headerTuck.tucked ? "is-tucked" : ""}`}
        style={{ "--tuck": `${headerTuck.tuck}px` } as CSSProperties}
      >
        <div className="sf-wrap sf-header__row">
          <a
            href="/"
            className="sf-logo"
            onClick={(e) => {
              e.preventDefault();
              pageScrollAt.current = Date.now();
              if (hold.current) hold.current.moved = true;
              clearFilters();
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <ShopLogo />
          </a>
          <form ref={searchRef} className="sf-search" role="search" onSubmit={submitSearch}>
            <label className="sh-visually-hidden" htmlFor="sf-q">
              Search
            </label>
            <SearchField
              id="sf-q"
              value={draftQuery}
              placeholder="Search by product, character, series or JAN code…"
              currency={currency}
              onChange={(text) => {
                setDraftQuery(text);
                if (!text && urlQuery) navigate("/", { replace: true });
              }}
              onSearch={search}
              onProduct={openProduct}
              onSeries={(name) => go(seriesPath(name))}
              onCategory={(id) => go(categoryPath(tree, id))}
            />
            <button type="submit" aria-label="Search">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.6-3.6" />
              </svg>
            </button>
          </form>
          <div className="sf-header__actions">
            <button type="button" className="sh-icon-btn" onClick={toggleTheme} title="Toggle theme" aria-label="Toggle dark mode">
              {theme === "dark" ? "☀" : "☾"}
            </button>
            {isOn("rewards") && <PointsChip email={auth.email} />}
            <AccountMenu email={auth.email} user={auth.user} onSignOut={auth.signOut} />
            <button
              type="button"
              ref={wishBtn}
              className={`sf-head-link sf-wish ${wishOnly ? "is-on" : ""}`}
              aria-pressed={wishOnly}
              onClick={() => {
                sayResults();
                go(wishOnly ? "/" : WISHLIST_PATH);
                scrollShop();
              }}
              aria-label={`Wishlist, ${wishlist.count} items`}
            >
              <span className="sf-red">♥</span>
              <RollNumber key={wishlist.loaded ? "l" : "w"} value={String(wishlist.count)} still={!wishlist.loaded} />
            </button>
            <button
              type="button"
              className={`sf-cart-btn ${bump ? (bump % 2 ? "is-bump-a" : "is-bump-b") : ""}`}
              onClick={() => setCartOpen(true)}
              // begins with what is on the button ("Cart", the count), so voice control ("click Cart") finds it
              aria-label={`Cart ${cart.count} ${cart.count === 1 ? "item" : "items"}`}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 6h15l-1.5 9h-12z" />
                <path d="M6 6 5 3H2" />
                <circle cx="9" cy="20" r="1.4" />
                <circle cx="18" cy="20" r="1.4" />
              </svg>
              <span className="sf-cart-btn__label">Cart</span>{" "}
              {/* with the flag on the badge stays put and its number rolls (RollNumber); off, it is replaced and pops as before */}
              <span key={isOn("livelyMotion") ? undefined : bump} className="sf-cart-btn__n">
                <RollNumber value={String(cart.count)} />
              </span>
            </button>
          </div>
        </div>
        {!phoneHeader && navRow}
      </header>
      {phoneHeader && navRow}

      {/* one listener for every home page block; a middle click only fires auxclick */}
      <div ref={pageRef} onClickCapture={countHomeClick} onAuxClickCapture={countHomeClick}>
        {productId ? (
          <main id="product" className="sf-wrap">
            <ProductPage
              id={productId}
              initial={initialProduct}
              a={actions}
              tree={tree}
              cartQty={cart.qtyOf}
              cartSubtotal={cart.subtotal}
              cartLines={cart.lines}
              onAddQty={(p, qty) => addToCart(p, qty)}
              onBuyNow={buyNow}
              onViewCart={() => setCartOpen(true)}
              onToast={flash}
              onCategory={(id) => setCategory(`id:${id}`)}
              onHome={() => {
                clearFilters();
                window.scrollTo({ top: 0 });
              }}
            />
          </main>
        ) : (
          <ShopBody
            top={
              onTop && (
                <Opening on={isOn("cloverTheme")}>
                  {banner || <HeroWait />}
                  {cloverShown && wall(homeReady)}
                </Opening>
              )
            }
          >
            {/* Sidebar (becomes a slide-over sheet on small screens) */}
            {filtersLayer.mounted && (
              <div
                ref={sheetBackdrop}
                className="sh-overlay sf-sidebar-overlay"
                data-state={filtersLayer.closing ? "closing" : undefined}
                inert={filtersLayer.closing || undefined}
                onClick={() => setFiltersOpen(false)}
              />
            )}
            <aside
              ref={sidebarRef}
              className={`sf-sidebar ui-scroll-fade ${filtersOpen ? "is-open" : ""}`}
              aria-label={FILTERS_LABEL}
              role={filtersOpen ? "dialog" : undefined}
              aria-modal={filtersOpen || undefined}
            >
              <div className="sf-sidebar__mobile-head">
                <strong>{FILTERS_LABEL}</strong>
                <button type="button" className="sh-icon-btn" onClick={() => setFiltersOpen(false)} aria-label="Close filters">
                  ×
                </button>
              </div>
              {hasTree ? (
                <CategoryNav
                  tree={tree}
                  totals={categoryTotals}
                  allCount={facets?.total ?? 0}
                  selectedId={filters.categoryId}
                  hrefFor={(id) => (id ? categoryPath(tree, id) : "/")}
                  onSelect={(id) => setCategory(id ? `id:${id}` : ALL)}
                />
              ) : (
                // until the home page's data says which categories there are, the list holds the sidebar's height (storefront.scss)
                <div className={`sf-panel sf-cats${home || store.error ? "" : " sf-cats--waiting"}`}>
                  <div className="sh-eyebrow sf-cats__label">Categories</div>
                  {[[ALL, facets?.total ?? 0] as [string, number], ...categories].map(([c, count]) => (
                    <button key={c} type="button" className={filters.category === c ? "is-active" : ""} onClick={() => setCategory(c)}>
                      <span>{c}</span>
                      <span className="sf-cats__count">{count || "—"}</span>
                    </button>
                  ))}
                </div>
              )}
              {/* the wishlist is the whole saved list: these would change nothing there */}
              {!wishOnly && (
                <div className="sf-panel sf-filters">
                  <div className="sh-eyebrow">Availability</div>
                  {AVAIL.map((a) => (
                    <label key={a.name} className="sf-check">
                      <input
                        type="checkbox"
                        checked={filters.avail[a.name]}
                        onChange={() => {
                          sayResults();
                          setFilters((f) => ({ ...f, avail: { ...f.avail, [a.name]: !f.avail[a.name] } }));
                        }}
                      />
                      <span className="sf-dot" style={{ background: a.color }} />
                      <span className="sf-check__name">{a.name}</span>
                      <span className="sf-muted sf-small">{availCounts[a.name]}</span>
                    </label>
                  ))}
                  <div className="sh-eyebrow sf-filters__price">Price (CAD)</div>
                  <div className="sf-pills">
                    {[...PRICES, ...(priceEntry ? [priceEntry] : [])].map((pr) => (
                      <button
                        key={pr.name}
                        type="button"
                        className={filters.price === pr.name ? "is-active" : ""}
                        aria-pressed={filters.price === pr.name}
                        onClick={() => pickPrice(pr.name)}
                      >
                        {pr.name}
                      </button>
                    ))}
                  </div>
                  {hasFilters && (
                    <button type="button" className="sf-clear" onClick={clearFilters}>
                      Clear all filters
                    </button>
                  )}
                </div>
              )}
              {sidebarDiscord && (
                <a className="sf-discord" href={DISCORD_URL} target="_blank" rel="noreferrer">
                  <img src={MASCOT} alt="" />
                  <strong>Join our Discord community</strong>
                  <span>Chat with fellow fans →</span>
                </a>
              )}
            </aside>

            <ShopColumn ref={mainRef} className="sf-main">
              {store.error && (
                <div className="sf-demo-note" role="alert">
                  <b>Can't reach the shop right now.</b> {store.error}{" "}
                  <button type="button" className="sf-link" onClick={store.reload}>
                    Try again
                  </button>
                </div>
              )}

              {notFound && (
                <div className="sf-notfound" role="status">
                  <img src={MASCOTS.clover} alt="" width={64} height={64} />
                  <div>
                    <b>We couldn't find that page.</b>
                    <span>It may have moved, or the link has a typo. Here's the shop instead: search above, or pick a section.</span>
                  </div>
                </div>
              )}
              {page && !wishOnly && (
                <header key={location.pathname} className="sf-landing ui-title-in">
                  <nav className="sf-crumbs" aria-label="Breadcrumb">
                    <a
                      href="/"
                      onClick={(e) => {
                        e.preventDefault();
                        clearFilters();
                      }}
                    >
                      Shop
                    </a>
                    {page.crumbs.map((c, i) => (
                      <span key={c.path}>
                        <span aria-hidden>›</span>
                        {i === page.crumbs.length - 1 ? (
                          <span aria-current="page">{c.name}</span>
                        ) : (
                          <a
                            href={c.path}
                            onClick={(e) => {
                              e.preventDefault();
                              go(c.path);
                            }}
                          >
                            {c.name}
                          </a>
                        )}
                      </span>
                    ))}
                  </nav>
                  <h1 className="sh-display">{page.h1}</h1>
                  <p>{page.intro}</p>
                </header>
              )}

              {/* the home page's one h1 is the banner's; without a banner (loading, no slides, or hidden in Page layout) it is here */}
              {isHome && !heroHasH1 && <h1 className="sh-visually-hidden">{intro.h1}</h1>}
              {/* until the home rows arrive they hold a screen's height above the grid, so the grid starts below the fold and the
                  rows take its place instead of pushing it down (that jump was a layout shift of 0.71 on phones) */}
              {homeWaiting && (
                <div className="sf-home-wait" role="status" aria-busy="true">
                  <span className="sh-visually-hidden">Loading the shop</span>
                  {!onTop && <div className="sh-skeleton sf-home-wait__banner" aria-hidden />}
                  <div className="sf-grid" aria-hidden>
                    {Array.from({ length: 4 }, (_, i) => (
                      <SkeletonCard key={i} n={lively ? i : undefined} />
                    ))}
                  </div>
                </div>
              )}
              {sections.map((s, i) =>
                !s.visible || !blocks[s.id] ? null : lazyRows ? (
                  // flag "lazyRows": laid out and drawn only once the visitor nears it (LazyBlock.tsx); the first block never waits
                  <LazyBlock
                    key={blockKey(s.id)}
                    id={s.id}
                    wait={lazyWait && s.id !== firstBlock}
                    hold={homeWaiting || (firstHeld >= 0 && i >= firstHeld)}
                    size={s.id === "shop" && view !== "list" ? (w) => gridGuess(w, results.items.length, view === "compact") : undefined}
                  >
                    {blocks[s.id]}
                  </LazyBlock>
                ) : (
                  <Fragment key={blockKey(s.id)}>{blocks[s.id]}</Fragment>
                ),
              )}
            </ShopColumn>
          </ShopBody>
        )}
      </div>

      <Footer
        currency={currency}
        onCurrency={setCurrency}
        onNav={setNav}
        navShown={navShown}
        tabs={shownCategoryTabs}
        onOpenTab={openTab}
      />

      {cartLayer.mounted && (
        <CartDrawer
          closing={cartLayer.closing}
          lines={cart.lines}
          subtotal={cart.subtotal}
          currency={currency}
          onQty={cart.setQty}
          onAdd={(p) => cart.add(p)}
          onOpen={(p) => {
            setCartOpen(false);
            openProduct(p);
          }}
          onClose={() => setCartOpen(false)}
          freshIds={arrival.fresh}
          unlocked={arrival.unlocked}
          onUnlockedPlayed={arrival.played}
        />
      )}
      {notifyLayer.mounted && notifyShown && (
        <NotifyDialog
          closing={notifyLayer.closing}
          product={notifyShown}
          email={auth.email}
          onClose={() => setNotify(null)}
          onDone={(m) => {
            setNotify(null);
            flash(m);
          }}
        />
      )}
      {needsWelcome && auth.user ? (
        <Suspense fallback={null}>
          <Welcome
            user={auth.user}
            onClose={() => {
              setWelcomeDone(true);
              setWelcome(null);
            }}
          />
        </Suspense>
      ) : (
        welcome && auth.user && <WelcomeCard user={auth.user} isNew={welcome.isNew} onClose={closeWelcome} />
      )}
      {isOn("findsToast") ? (
        // the message is announced through the site's live region (flash above); the toast inside keeps one element across messages,
        // so it does not lose the pointer on a new one
        <div>
          {toastLayer.mounted && toastShown && (
            <div
              className="sh-toast sh-toast--finds"
              data-state={toastLayer.closing ? "closing" : undefined}
              inert={toastLayer.closing || undefined}
              style={{ "--toast-top": `${Math.round((headerRef.current?.getBoundingClientRect().bottom ?? 56) + 8)}px` } as CSSProperties}
              onMouseEnter={holdToast}
              onMouseLeave={releaseToast}
              // a tap fires mouse-enter but never mouse-leave, so a touch lets go as soon as it ends
              onPointerUp={(e) => e.pointerType === "touch" && releaseToast()}
              onFocus={holdToast}
              onBlur={releaseToast}
            >
              {toastShown.action && lively && livelyCalm() && <ToastPeek headerRef={headerRef} />}
              {toastShown.text}
              {isOn("actionMotion") && toastShown.progress !== undefined && (
                <span key={`${toastShown.text}${toastShown.progress}`} className="sh-toast__progress" aria-hidden="true">
                  <i style={{ "--p": toastShown.progress } as CSSProperties} />
                </span>
              )}
              {toastShown.action && (
                <button
                  type="button"
                  className="sh-toast__action"
                  onClick={() => {
                    dismissToast();
                    toastShown.action?.run();
                  }}
                >
                  {toastShown.action.label}
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        toast &&
        !cartOpen && (
          <div key={toast} className="sh-toast">
            {toast}
          </div>
        )
      )}
    </div>
  );
}

/**
 * Who the shop is, right under the banner: what a first-time visitor wants to know before trusting a shop they have not heard of.
 * A real place and real events come first (any shop can write "authentic"), then the two promises. The first two lead to the
 * pages that back them up. `events` is how many events the shop has been at lately and `when` says when ("in 2026"; recentPastEvents in events/dates.ts).
 * Behind the noDutiesLine flag a fifth fact gets a row of its own under the four, so the two and four column rows stay full.
 */
export function TrustStrip({ events, when }: { events: number; when: string }) {
  const items: { icon: ShopIconName; title: string; text: string; to?: string; ownRow?: boolean }[] = [
    { icon: "pin", title: "Based in Calgary, Alberta", text: "From fans, for fans, since 2022", to: "/about" },
    events > 0
      ? {
          icon: "booth",
          title: `At ${events} event${events === 1 ? "" : "s"} ${when}`,
          text: "Across Western Canada",
          to: "/events",
        }
      : { icon: "booth", title: "Meet us in person", text: "Across Western Canada", to: "/events" },
    { icon: "genuine", title: "100% authentic", text: "Officially licensed goods only" },
    {
      icon: "truck",
      title: offersFreeShipping() ? `Free shipping over ${freeShippingLabel()}` : "Tracked shipping",
      text: `Canada & US · ships in ${handlingLabel()}`,
    },
    ...(isOn("noDutiesLine")
      ? [{ icon: "box" as const, title: "No duties or brokerage within Canada", text: "Orders ship from Calgary", ownRow: true }]
      : []),
  ];
  return (
    <ul className="sf-trust" aria-label="About the shop">
      {items.map((t) => {
        const inner = (
          <>
            <span className="sf-trust__icon">
              <ShopIcon name={t.icon} size={20} />
            </span>
            <div>
              <b>{t.title}</b>
              <span>{t.text}</span>
            </div>
          </>
        );
        return (
          <li key={t.title} className={t.ownRow ? "sf-trust__row" : undefined}>
            {t.to ? (
              <Link to={t.to} className="sf-trust__link">
                {inner}
              </Link>
            ) : (
              inner
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A placeholder card with the real card's shape: a square photo, a small line for the series, two lines for the name and the price row
 * with its round button. Flag off: the old three bars.
 */
function SkeletonCard({ n }: { n?: number }) {
  const style = n === undefined ? undefined : ({ "--n": n } as CSSProperties);
  if (!isOn("livelyMotion")) {
    return (
      <div className="sf-card sf-card--skeleton">
        <div className="sh-skeleton" style={{ aspectRatio: "1" }} />
        <div className="sh-skeleton" style={{ height: 14, margin: "12px 12px 6px" }} />
        <div className="sh-skeleton" style={{ height: 14, width: "50%", margin: "0 12px 14px" }} />
      </div>
    );
  }
  return (
    <div className="sf-card sf-card--skeleton" aria-hidden style={style}>
      <div className="sf-card__media">
        <div className="sh-skeleton sf-skel__photo" />
      </div>
      <div className="sf-card__body">
        <span className="sf-card__series sh-skeleton sf-skel__series" />
        <div className="sf-card__name sf-skel__name">
          <span className="sh-skeleton" />
          <span className="sh-skeleton" />
        </div>
        <div className="sf-card__buyrow">
          <span className="sh-skeleton sf-skel__price" />
          <span className="sh-skeleton sf-skel__dot" />
        </div>
      </div>
    </div>
  );
}

/**
 * The top of the home page. In the Clover theme the banner, the promo tiles and the wall sit on one green field that spans the whole
 * window (storefront.scss ".sf-opening", theme-clover.scss). The field is wider than the column it is drawn in, so the box measures
 * where the window's edges are and hands them to the style as --open-x / --open-w. In every other theme the box does not exist.
 */
function Opening({ on, children }: { on: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      el.style.setProperty("--open-x", `${-Math.round(el.getBoundingClientRect().left)}px`);
      el.style.setProperty("--open-w", `${document.documentElement.clientWidth}px`);
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    if (el.parentElement) ro?.observe(el.parentElement);
    ro?.observe(document.documentElement);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [on]);
  // the sidebar changing sides moves the box without resizing it: measure again after every render
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.setProperty("--open-x", `${-Math.round(el.getBoundingClientRect().left)}px`);
    el.style.setProperty("--open-w", `${document.documentElement.clientWidth}px`);
  });
  if (!on) return <>{children}</>;
  return (
    <div ref={box} className="sf-opening">
      {children}
    </div>
  );
}

/** Once per browser session: the banner's first showing on the home page plays its two-beat entrance (flag "livelyMotion"). */
const HERO_INTRO_KEY = "sf-hero-intro";

export function HeroRow({
  heading = homeCopy().h1,
  slides,
  currency,
  closingSoon,
  maxOff,
  onPreorders,
  onSale,
}: {
  heading?: string;
  slides: BannerAd[];
  currency: Currency;
  closingSoon: number;
  maxOff: number;
  /** Opens the pre-orders; without it (none open) there is no pre-orders card. */
  onPreorders?: () => void;
  onSale: () => void;
}) {
  const hero = useRef<HTMLDivElement>(null);
  const hasSlides = slides.length > 0;
  // First home load of the browser session: the picture opens up (never transparent, so it paints at once), then the words rise.
  // The class is only there while it plays; a timer takes it off whatever happens, and the elements that played are marked so
  // taking it off starts nothing again (storefront.scss "hero entrance").
  useLayoutEffect(() => {
    const el = hero.current;
    if (!el || !hasSlides || !livelyCalm() || isRestoring()) return;
    if (typeof CSS === "undefined" || !CSS.supports("clip-path", "inset(0 round 1px)")) return;
    try {
      if (sessionStorage.getItem(HERO_INTRO_KEY)) return;
    } catch {
      return;
    }
    const top = el.getBoundingClientRect();
    if (top.bottom < 0 || top.top > innerHeight) return;
    try {
      sessionStorage.setItem(HERO_INTRO_KEY, "1"); // marked when it starts: leaving before it ends must not replay it on Back
    } catch {
      return;
    }
    el.classList.add("is-intro");
    let ended = 0;
    let done = false;
    const finish = (played: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(failsafe);
      el.removeEventListener("animationend", onEnd);
      if (played) {
        for (const part of el.querySelectorAll(".sf-hero__photo, .sf-hero__text, .sf-ads__button"))
          part.setAttribute("data-intro-done", "");
      }
      el.classList.remove("is-intro");
    };
    const onEnd = (e: AnimationEvent) => {
      if (e.animationName === "lv-title-in" && (e.target as Element).classList.contains("sf-hero__text")) ended++;
      if (e.animationName === "lv-hero-photo") ended++;
      if (ended >= (el.querySelector(".sf-hero__photo") ? 2 : 1)) finish(true);
    };
    el.addEventListener("animationend", onEnd);
    const failsafe = window.setTimeout(() => finish(true), 1000);
    return () => finish(false);
  }, [hasSlides]);

  if (!slides.length) return null;

  return (
    <div ref={hero} className="sf-hero">
      <BannerAds ads={slides} heading={heading} currency={currency} />
      <div className="sf-promos">
        {onPreorders && (
          <button type="button" className="sf-promo" onClick={onPreorders}>
            <span className="sf-promo__eyebrow" style={{ color: "var(--blue)" }}>
              {closingSoon ? "Pre-orders closing soon" : "Pre-orders"}
            </span>
            <span className="sf-promo__title sh-display">
              {closingSoon
                ? `${closingSoon} item${closingSoon === 1 ? "" : "s"} close in the next 30 days →`
                : "Reserve upcoming releases →"}
            </span>
          </button>
        )}
        {maxOff > 0 ? (
          <button type="button" className="sf-promo sf-promo--sale" onClick={onSale}>
            <span className="sf-promo__eyebrow">Sale</span>
            <span className="sf-promo__title sh-display">Up to {maxOff}% off selected items →</span>
          </button>
        ) : (
          <a className="sf-promo sf-promo--gold" href={DISCORD_URL} target="_blank" rel="noreferrer">
            <span className="sf-promo__eyebrow">Community</span>
            <span className="sf-promo__title sh-display">Join our Discord community →</span>
          </a>
        )}
      </div>
    </div>
  );
}

/** The header's category tabs (flag "categoryTabs") as plain links, for the home page's "Shop by type" and the footer. */
function CategoryTabLinks({ tabs, onOpen }: { tabs: CategoryTab[]; onOpen: (path: string) => void }) {
  return (
    <>
      {tabs.map((tab) => (
        <a
          key={tab.path}
          href={tab.path}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            onOpen(tab.path);
          }}
        >
          {tab.name}
        </a>
      ))}
    </>
  );
}

export function Footer({
  currency,
  onCurrency,
  onNav,
  navShown,
  tabs,
  onOpenTab,
}: {
  currency: Currency;
  onCurrency: (c: Currency) => void;
  onNav: (n: NavKey) => void;
  /** Whether a section's link is shown (Sale and Pre-Orders are hidden while empty). */
  navShown: (n: NavKey) => boolean;
  /** The category tabs shown in the header, linked here too. */
  tabs: CategoryTab[];
  onOpenTab: (path: string) => void;
}) {
  const go = (n: NavKey) => (e: React.MouseEvent) => {
    e.preventDefault();
    onNav(n);
  };
  // with the email sign-up on, the footer draws once the form can draw with it, so the form never pushes the bottom line down
  const footer = useFooterReady();
  if (!footer.ready) return null;
  return (
    <footer className="sf-footer">
      <div className="sf-wrap sf-footer__grid">
        <div className="sf-footer__brand">
          <ShopLogo />
          <p>{FOOTER_LINE}</p>
        </div>
        <div className="sf-footer__col">
          <span className="sf-footer__h">Shop</span>
          {SECTIONS.filter((sct) => navShown(sct.nav)).map((sct) => (
            <a key={sct.path} href={sct.path} onClick={go(sct.nav)}>
              {sct.h1}
            </a>
          ))}
          <CategoryTabLinks tabs={tabs} onOpen={onOpenTab} />
          {SHOW_EBAY_STORE && (
            <a href={EBAY_URL} target="_blank" rel="noreferrer">
              eBay store
            </a>
          )}
          <Link to="/events">Events</Link>
          {isOn("organizerPage") && <Link to="/organizers">For event organizers</Link>}
          <Link to="/sold">Sold pieces</Link>
        </div>
        <div className="sf-footer__col">
          <span className="sf-footer__h">Help</span>
          <Link to="/about">About us</Link>
          <Link to="/support#preorders">Pre-order policy</Link>
          <Link to="/support#shipping">Shipping &amp; duties</Link>
          <Link to="/support#returns">Returns &amp; damaged items</Link>
          <Link to="/order-status">Order status</Link>
          <Link to="/support#contact">Contact</Link>
          <a href="/legal/terms">Terms of Service</a>
          <a href="/legal/privacy">Privacy Policy</a>
        </div>
        <div className="sf-footer__col">
          <span className="sf-footer__h">Community</span>
          <a href={DISCORD_URL} target="_blank" rel="noreferrer">
            Join our Discord community
          </a>
          <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer">
            Instagram
          </a>
        </div>
      </div>
      {footer.form && (
        <div className="sf-wrap sf-footer__signup">
          <EmailSignup source="footer" />
        </div>
      )}
      <div className="sf-wrap sf-footer__bottom">
        <span>© {new Date().getFullYear()} Spin Hobby · spinhobby.com</span>
        <span className="sf-currency" role="group" aria-label="Currency">
          Prices in
          <button
            type="button"
            className={currency === "CAD" ? "is-active" : ""}
            aria-pressed={currency === "CAD"}
            onClick={() => onCurrency("CAD")}
          >
            CAD
          </button>
          <button
            type="button"
            className={currency === "USD" ? "is-active" : ""}
            aria-pressed={currency === "USD"}
            onClick={() => onCurrency("USD")}
          >
            USD
          </button>
          {currency === "USD" && <span className="sf-currency__note">USD is an estimate · you pay in CAD</span>}
        </span>
      </div>
    </footer>
  );
}
