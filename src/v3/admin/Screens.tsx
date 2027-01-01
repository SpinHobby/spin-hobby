import { PRODUCT_TYPES_LIST } from "../productTypes";
import { ProductTypeOptions } from "../ProductTypeOptions";
import { Dispatch, SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { dayLabel, discountPct, money, monthLabel, relativeAge, statusLabel } from "../format";
import { ProductCard, type CardActions } from "../storefront/ProductViews";
import { HeroRow } from "../storefront/Storefront";
import {
  BACKDROP_PHOTOS,
  MAX_ADS,
  MAX_PICKED,
  PRODUCTS_HERO_ID,
  SEEN_ADS,
  adTiming,
  dealBackdrops,
  eventHold,
  isWelcomeAd,
  productsHero,
  type AdBackdrop,
  type BannerAd,
} from "../../components/shop/adRules";
import { resized, type PhotoFrame } from "../photo";
import { AdEventField } from "./AdEventField";
import { BannerPhotoFocus } from "./BannerPhotoFocus";
import { PhotoFocusEditor } from "./PhotoFocusEditor";
import { loadFocus } from "./photoFocus";
import { useEscape } from "../hooks";
import type { AdminState, Availability, HeroSlide, Order, Product, StoreEvent, StoreSettings } from "../types";
import { BoxPhotosCheck, ConditionFields } from "./ConditionFields";
import { AddProductDrawer, InlineStock, PhotoUploader, StockField } from "./Merch";
import { ProductFilters } from "./ProductFilters";
import { ShopperFunnel } from "./ShopperFunnel";
import { WeekByWeek } from "./WeekByWeek";
import { TrafficTests } from "./TrafficTests";
import { SalesBySource } from "./SalesBySource";
import { EmailList } from "./EmailList";
import { EmailUsage } from "./EmailUsage";
import { SearchMisses } from "./SearchMisses";
import { GleamshelfStats } from "./GleamshelfStats";
import {
  activeFilterCount,
  DEFAULT_SORT,
  densityFor,
  FRONT_PAGE_SLOTS,
  EMPTY_FILTERS,
  filterQuery,
  filtersFromShortcut,
  addedLabel,
  loadPrefs,
  PAGE_SIZES,
  savePrefs,
  STATE_META,
  useCatalog,
  useDebounced,
  useElementWidth,
  type CatalogFilters,
  type Sort,
  type SortDir,
  type SortKey,
} from "./catalog";
import { CategorySelect } from "./Categories";
import { buildTree, indentLabel } from "../categoryTree";
import { addressLine, customerName, type AdminData, type Screen } from "./data";
import { ProductBackgroundSection } from "./ProductBackgrounds";
import { photo } from "../photo";
import { Card, CheckboxField, Drawer, EmptyState, Skeleton } from "../../components";
import type { ToastInput } from "../../components/hooks";
import { FrontRank, MoveArrows } from "./FrontPage";
import { SquarePhotos } from "./SquarePhotos";
import { ProductPoints } from "./ProductPoints";
import { ProductShipping } from "./ShippingRange";
import { PackedSizeCounts } from "./PackedSizeCounts";
import { packedSizeColumns, packedSizeForm, readPackedSize } from "./packedSize";
import { isOn } from "../../features";
import { EbayListing } from "./EbayListing";
import { ProductModel3D } from "./ProductModel3D";
import { EbaySettings } from "./EbaySettings";
import { PhotoSizeCard } from "./PhotoSizeCard";
import { PolicyReports } from "./PolicyReports";
import { PageLayoutCard } from "./PageLayout";
import { BoothPhotosCard } from "./BoothPhotos";
import { ThemePicker } from "./ThemePicker";
import { SeriesSelect } from "./SeriesSelect";
import { ImprovePhotosDialog } from "./PhotoQueue";
import { RedoDialog } from "./Redo";
import { LabelsDialog } from "./Labels";
import { useSeriesList } from "./seriesList";
import { useCharacterSuggestions } from "./characterHealth";
import { OrderPickupAndGift } from "./OrderPickup";
import { OrderLabel } from "./OrderLabel";
import { unusedLabel, useShippingLabel, voidLabelWords } from "./shippingLabel";
import { isPickupOrder, pickupLabel } from "./orderDelivery";
import { OrderStageBadge } from "./OrderStageBadge";
import { can, refundedOf, type StagedOrder } from "./orderStage";
import { shopDate, shopDay, shopDayEndIso, shopDayStartIso } from "./shopTime";
import { MoveToSquareDialog, SourceBadge, VisibilityToggle } from "./ProductSource";
import { isShown, setVisible } from "./sourceState";
import { ZeroHideButton, type ZeroHideResult } from "./ZeroHideButton";
import { GlossaryCard } from "../glossary/GlossaryCard";
import { OrderMoneyActions, RefundedSoFar } from "./OrderMoneyActions";
import { cancelledUnpaidWords, refundErrorToast } from "./orderPayment";
import { PaymentNotice } from "./PaymentWords";
import { transitRange } from "../shopTransit";
import { announcementHref } from "../storefront/announcement";

export interface Ctx {
  data: AdminData;
  setData: Dispatch<SetStateAction<AdminData>>;
  reload: () => void;
  isOwner: boolean;
  flash: (m: ToastInput) => void;
  go: (s: Screen, extra?: { productFilter?: string; orderTab?: string }) => void;
  productFilter: string;
  setProductFilter: (f: string) => void;
  orderTab: string;
  setOrderTab: (t: string) => void;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

// cards and empty states are the shared ones (../ui), so every panel page looks the same
const Empty = EmptyState;

function Thumb({ src, size = 44 }: { src?: string | null; size?: number }) {
  return (
    <div className={`sh-thumb ${src ? "" : "sh-ph sh-ph--xs"}`} style={{ width: size, height: size, borderRadius: 9 }}>
      {src && <img {...photo(src, size * 2)} alt="" loading="lazy" />}
    </div>
  );
}

const PREVIEW_ACTIONS: CardActions = {
  currency: "CAD",
  inCart: () => false,
  wished: () => false,
  onAdd: () => {},
  onNotify: () => {},
  onWish: () => {},
  onOpen: () => {},
};

/** Mirrors the server's product_status() so previews match what shoppers will see after saving. */
function previewStatus(availability: Availability, stock: number | null, orderBy: string | null, lowThreshold: number): Product["status"] {
  // open until the end of the order-by day on the shop's clock, as the server and the storefront say (docs/SHOP-TIME.md)
  if (availability === "preorder") return orderBy && Date.now() > Date.parse(shopDayEndIso(orderBy) ?? "") ? "closed" : "pre";
  if (stock == null) return "in";
  if (stock <= 0) return "out";
  return stock <= lowThreshold ? "low" : "in";
}

function StorefrontPreview({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`ad-preview ${className}`}>
      <div className="ad-preview__label">
        <span className="ad-dot" style={{ background: "var(--teal)" }} />
        {label}
      </div>
      <div className="sf ad-preview__stage">{children}</div>
    </div>
  );
}

// ================================================================ Dashboard
export function DashboardScreen({ ctx }: { ctx: Ctx }) {
  const d = ctx.data.dashboard;
  const loading = ctx.data.loading;
  const toShip = ctx.data.orders.filter((o) => (o.status === "paid" || o.status === "fulfilled") && !isPickupOrder(o));
  const ordersToday = d?.ordersToday ?? 0;
  const kpis = [
    {
      label: "Today's sales",
      value: money(d?.salesTodayCents ?? 0),
      note: `${ordersToday} order${ordersToday === 1 ? "" : "s"} today`,
      color: "var(--muted)",
      go: () => ctx.go("Orders"),
    },
    {
      label: "Orders to ship",
      value: String(d?.toShip ?? 0),
      note: d?.toShip ? `Oldest ${d.oldestToShipDays} day${d.oldestToShipDays === 1 ? "" : "s"}` : "All caught up",
      color: d?.toShip ? "var(--red)" : "var(--teal)",
      go: () => ctx.go("Orders", { orderTab: "To ship" }),
    },
    {
      label: "Open pre-orders",
      value: String(d?.preorderProducts ?? 0),
      note: `${d?.reservedUnits ?? 0} units reserved`,
      color: "var(--blue)",
      go: () => ctx.go("Products", { productFilter: "Pre-order" }),
    },
    {
      label: "Low / sold out",
      value: String(d?.lowStock ?? 0),
      note: `${d?.alertsWaiting ?? 0} restock alerts waiting`,
      color: "var(--teal)",
      go: () => ctx.go("Products", { productFilter: "Low / sold out" }),
    },
  ];
  const openOrder = (id: number) => {
    ctx.go("Orders");
    window.setTimeout(() => window.dispatchEvent(new CustomEvent("ad:open-order", { detail: id })), 0);
  };

  return (
    <>
      <div className="ad-kpis">
        {kpis.map((k) => (
          <button key={k.label} type="button" className="ad-kpi" onClick={k.go}>
            <span className="ad-kpi__label">{k.label}</span>
            {loading ? (
              <span className="sh-skeleton" style={{ height: 34, width: "60%" }} />
            ) : (
              <span className="ad-kpi__value sh-display">{k.value}</span>
            )}
            <span className="ad-kpi__note" style={{ color: k.color }}>
              {k.note}
            </span>
          </button>
        ))}
      </div>
      <div className="ad-dash">
        <Card
          title="Orders to ship"
          action={
            <button type="button" className="ad-link" onClick={() => ctx.go("Orders")}>
              All orders →
            </button>
          }
        >
          {toShip.length === 0 ? (
            <Empty>{loading ? "Loading…" : "Nothing waiting to ship. Nice."}</Empty>
          ) : (
            toShip.slice(0, 6).map((o) => (
              <button key={o.id} type="button" className="ad-line ad-line--btn" onClick={() => openOrder(o.id)}>
                <span className="ad-line__id">#{o.id}</span>
                <span className="ad-line__main">
                  {customerName(o)} · {(o.order_items ?? []).map((i) => i.name).join(", ") || o.billing_email}
                </span>
                <span className="ad-muted ad-sm">{relativeAge(o.created_at)}</span>
                <span className="ad-line__total">{money(o.total_cents)}</span>
              </button>
            ))
          )}
        </Card>
        <div className="ad-stack">
          <Card
            title="Low stock"
            action={
              <button type="button" className="ad-link" onClick={() => ctx.go("Products", { productFilter: "Low / sold out" })}>
                View →
              </button>
            }
          >
            {(d?.lowStockList ?? []).length === 0 ? (
              <Empty>{loading ? "Loading…" : "Stock levels look healthy."}</Empty>
            ) : (
              d!.lowStockList.slice(0, 5).map((p) => {
                const qty = p.stock_count ?? 0;
                return (
                  <div key={p.id} className="ad-line">
                    <span className="ad-line__main">{p.name}</span>
                    <span className="ad-strong ad-sm" style={{ color: qty <= 0 ? "var(--muted)" : "var(--red)" }}>
                      {qty <= 0 ? "Sold out" : `${qty} left`}
                    </span>
                    {p.alerts_waiting !== undefined && <span className="ad-muted ad-sm">{p.alerts_waiting} alerts</span>}
                  </div>
                );
              })
            )}
          </Card>
          <Card
            title="Pre-orders closing soon"
            action={
              <button type="button" className="ad-link" onClick={() => ctx.go("Products", { productFilter: "Pre-order" })}>
                View →
              </button>
            }
          >
            {(d?.closingPreorders ?? []).length === 0 ? (
              <Empty>{loading ? "Loading…" : "No pre-orders with an order-by date."}</Empty>
            ) : (
              d!.closingPreorders.slice(0, 4).map((p) => (
                <div key={p.id} className="ad-line">
                  <span className="ad-line__main">{p.name}</span>
                  <span className="ad-strong ad-sm" style={{ color: "var(--red)" }}>
                    closes {dayLabel(p.order_by_date)}
                  </span>
                </div>
              ))
            )}
          </Card>
        </div>
      </div>
      <ShopperFunnel />
      <WeekByWeek />
      <TrafficTests />
      {ctx.isOwner && <SalesBySource />}
      <GleamshelfStats />
      <SearchMisses flash={ctx.flash} />
      <EmailUsage />
      {isOn("emailSignup") && ctx.isOwner && <EmailList flash={ctx.flash} />}
    </>
  );
}

// ================================================================ Products
async function patchProduct(ctx: Ctx, id: string, body: Record<string, unknown>) {
  await api(`/admin/products/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
}

const ago = (iso: string) => {
  const a = relativeAge(iso);
  return a === "just now" ? a : `${a} ago`;
};
/** The first click on a column sorts the natural way: A→Z, cheapest and lowest stock first, newest first. */
const FIRST_DIR: Record<SortKey, SortDir> = {
  name: "asc",
  category: "asc",
  price: "asc",
  stock: "asc",
  status: "asc",
  release: "asc",
  updated: "desc",
  created: "desc",
  added_here: "desc",
  alerts: "desc",
  front: "asc",
};
const stockStatus = (stock: number | null, low: number) => (stock === null ? "in" : stock <= 0 ? "out" : stock <= low ? "low" : "in");

function SortHeader({ label, k, sort, onSort }: { label: string; k: SortKey; sort: Sort; onSort: (s: Sort) => void }) {
  const on = sort.key === k;
  return (
    <span role="columnheader" aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        className={`ad-sort ${on ? "is-active" : ""}`}
        onClick={() => onSort(on ? { key: k, dir: sort.dir === "asc" ? "desc" : "asc" } : { key: k, dir: FIRST_DIR[k] })}
      >
        {label}
        <span aria-hidden>{on ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</span>
      </button>
    </span>
  );
}

/** One product as a tappable card, for narrow screens where a table would force sideways scrolling. */
function ProductCardRow({
  ctx,
  p,
  tree,
  selected,
  open,
  onSelect,
  onOpen,
  onFeature,
  onStock,
  onMove,
  onToggleVisible,
  visibilityBusy,
  onZeroHide,
  arrange,
}: {
  ctx: Ctx;
  p: Product;
  tree: ReturnType<typeof buildTree>;
  selected: boolean;
  open: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onFeature: () => void;
  onStock: (stock: number | null) => void;
  onMove: () => void;
  onToggleVisible: () => void;
  visibilityBusy: boolean;
  onZeroHide: (result: ZeroHideResult) => void;
  /** Set while arranging the homepage order: this product's controls. */
  arrange?: { first: boolean; last: boolean; busy: boolean; onMove: (direction: -1 | 1) => void };
}) {
  const st = STATE_META[p.state ?? "in"];
  const place = p.categoryId ? tree.path(p.categoryId).join(" › ") : (p.category ?? "");
  const sub = [p.series, p.janCode, p.sku].filter(Boolean).join(" · ");
  const stock =
    p.source === "manual" && p.state !== "retired" ? (
      <InlineStock ctx={ctx} p={p} onChange={onStock} />
    ) : p.stockCount == null ? (
      "∞"
    ) : (
      p.stockCount
    );
  return (
    <div
      role="listitem"
      tabIndex={0}
      className={`ad-pcard ${open ? "is-selected" : ""} ${selected ? "is-checked" : ""} ${p.state === "retired" ? "is-retired" : ""}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) onOpen();
      }}
      aria-label={`${p.name}, ${st.label}. Tap to edit.`}
    >
      <label className="ad-pcard__check" onClick={(e) => e.stopPropagation()}>
        <input type="checkbox" checked={selected} onChange={onSelect} aria-label={`Select ${p.name}`} />
      </label>
      <Thumb src={p.images[0]} size={60} />
      <div className="ad-pcard__body">
        <div className="ad-pcard__name">{p.name}</div>
        {(sub || (p.variationCount ?? 0) > 1) && (
          <div className="ad-pcard__sub">
            {(p.variationCount ?? 0) > 1 && <span className="ad-tag-var">{p.variationCount} variations</span>}
            {sub}
          </div>
        )}
        {p.isFeatured && (
          <div className="ad-pcard__front" onClick={(e) => e.stopPropagation()}>
            <span className="ad-muted ad-sm">Homepage</span> <FrontRank p={p} />
            {arrange && <MoveArrows name={p.name} first={arrange.first} last={arrange.last} busy={arrange.busy} onMove={arrange.onMove} />}
          </div>
        )}
        <div className="ad-pcard__source" onClick={(e) => e.stopPropagation()}>
          <SourceBadge p={p} canMove={ctx.isOwner} onMove={onMove} />
          <label className="ad-pcard__show">
            <VisibilityToggle p={p} busy={visibilityBusy} onToggle={onToggleVisible} />
            <span>On website</span>
          </label>
          <ZeroHideButton
            id={p.id}
            name={p.name}
            shown={isShown(p)}
            source={p.source === "manual" ? "manual" : "square"}
            retired={p.state === "retired"}
            onDone={onZeroHide}
            flash={ctx.flash}
          />
        </div>
        <div className="ad-pcard__facts">
          <b>{p.priceCents == null ? "—" : money(p.priceCents)}</b>
          <span className="ad-pcard__stock">
            Stock {stock}
            {(p.alertsWaiting ?? 0) > 0 && <span className="ad-alert-pill">🔔 {p.alertsWaiting}</span>}
          </span>
          <span className="sh-badge" style={{ background: st.color }}>
            {st.badge}
          </span>
        </div>
        {(place || p.createdAt || (p.status === "pre" && p.state === "pre")) && (
          <div className="ad-pcard__meta">
            {[
              place,
              p.status === "pre" && p.state === "pre" ? `${monthLabel(p.releaseMonth)} · order by ${dayLabel(p.orderByDate)}` : "",
              addedLabel(p)?.text ?? "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        )}
      </div>
      <button
        type="button"
        className={`ad-star ${p.isFeatured ? "is-on" : ""}`}
        aria-pressed={!!p.isFeatured}
        aria-label={p.isFeatured ? `Remove ${p.name} from featured` : `Feature ${p.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onFeature();
        }}
      >
        {p.isFeatured ? "★" : "☆"}
      </button>
    </div>
  );
}

/** The selected ids with the ones on screen first, in list order, so the stickers print in the order you see. */
function rowOrder(rows: Product[], selected: Set<string>) {
  const onScreen = rows.map((p) => p.id).filter((id) => selected.has(id));
  return [...onScreen, ...[...selected].filter((id) => !onScreen.includes(id))];
}

export function ProductsScreen({ ctx }: { ctx: Ctx }) {
  const [filters, setFilters] = useState<CatalogFilters>(() => filtersFromShortcut(ctx.productFilter) ?? EMPTY_FILTERS);
  const [prefs] = useState(loadPrefs);
  const [sort, setSort] = useState<Sort>(prefs.sort);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(prefs.pageSize);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set()); // kept across pages and filter changes
  const [bulkTarget, setBulkTarget] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [improving, setImproving] = useState(false);
  const [redoing, setRedoing] = useState(false);
  const [labelling, setLabelling] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const [moving, setMoving] = useState<Product | null>(null);
  const [visibilityBusy, setVisibilityBusy] = useState<Set<string>>(new Set());
  const drawerDirty = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const tree = useMemo(() => buildTree(ctx.data.categories), [ctx.data.categories]);

  // Layout follows the room the list actually has (the sidebar takes some), not the window: cards when it's tight,
  // otherwise columns drop away one by one instead of forcing a sideways scroll.
  const width = useElementWidth(listRef);
  const density = densityFor(width);
  const compact = density === "cards";

  // The dashboard's shortcuts ("Low / sold out") are one-shot: used for the first view, then cleared so they
  // don't re-apply on the next visit.
  const shortcut = ctx.productFilter;
  const clearShortcut = ctx.setProductFilter;
  useEffect(() => {
    if (shortcut !== "All") clearShortcut("All");
  }, [shortcut, clearShortcut]);
  useEffect(() => {
    savePrefs({ sort, pageSize });
  }, [sort, pageSize]);

  const q = useDebounced(filters.q);
  const min = useDebounced(filters.min);
  const max = useDebounced(filters.max);
  const effective = useMemo(() => ({ ...filters, q, min, max }), [filters, q, min, max]);
  const { data, loading, error, refresh, patch } = useCatalog(effective, sort, page, pageSize);

  const changeFilters = (change: Partial<CatalogFilters>) => {
    setFilters((f) => ({ ...f, ...change }));
    setPage(0);
    // Looking at the featured products means arranging the homepage, so list them in homepage order.
    if (change.featured === true && sort.key === DEFAULT_SORT.key) setSort({ key: "front", dir: "asc" });
    if (change.featured === false && sort.key === "front") setSort(DEFAULT_SORT);
  };
  const changeSort = (next: Sort) => {
    setSort(next);
    setPage(0);
  };
  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  // Arranging the homepage: only when every featured product is on screen, so the saved order is the whole order.
  const arranging = filters.featured && sort.key === "front";
  const canArrange = arranging && !loading && rows.length > 0 && rows.length === total;
  const [arrangeBusy, setArrangeBusy] = useState(false);
  const moveFront = async (index: number, direction: -1 | 1) => {
    const to = index + direction;
    if (to < 0 || to >= rows.length) return;
    const ids = rows.map((r) => r.id);
    [ids[index], ids[to]] = [ids[to], ids[index]];
    setArrangeBusy(true);
    try {
      await api("/admin/products/front-page-order", { method: "PUT", body: JSON.stringify({ ids }) });
      refresh();
      ctx.reload();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setArrangeBusy(false);
    }
  };
  const counts = data?.counts ?? null;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = activeFilterCount(filters) > 0;

  // After deleting or filtering away the last rows of a page, step back instead of showing an empty page.
  useEffect(() => {
    if (data && !rows.length && total > 0 && page > 0) setPage(Math.max(0, pages - 1));
  }, [data, rows.length, total, page, pages]);

  // Turning the page brings the top of the list back into view, like any paginated list.
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    listRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [page]);

  const allSelected = rows.length > 0 && rows.every((p) => selected.has(p.id));
  const toggleSelect = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () =>
    setSelected((cur) => {
      const next = new Set(cur);
      for (const p of rows) {
        if (allSelected) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });
  const bulkMove = async () => {
    if (!bulkTarget) return;
    const categoryId = bulkTarget === "none" ? null : bulkTarget;
    setBulkBusy(true);
    try {
      const res = await api<{ updated: number }>("/admin/products/bulk-category", {
        method: "POST",
        body: JSON.stringify({ ids: [...selected], categoryId }),
      });
      ctx.flash(
        `Moved ${res.updated} product${res.updated === 1 ? "" : "s"} ${categoryId ? `to ${tree.path(categoryId).join(" › ")}` : "out of their category"}`,
      );
      setSelected(new Set());
      setBulkTarget("");
      refresh();
      ctx.reload();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBulkBusy(false);
    }
  };
  /** Selects every product the filters match, on every page (not just the ones on screen). */
  const selectAllMatching = async () => {
    setSelectingAll(true);
    try {
      const res = await api<{ ids: string[]; truncated: boolean }>(`/admin/catalog/ids?${filterQuery(effective, sort)}`);
      setSelected(new Set(res.ids));
      if (res.truncated) ctx.flash(`Selected the first ${res.ids.length}. Narrow the filters to pick the rest.`);
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setSelectingAll(false);
    }
  };
  const allMatchingSelected = total > 0 && selected.size >= total && rows.every((p) => selected.has(p.id));
  const open = rows.find((p) => p.id === openId) ?? null;

  // Keep the dashboard's and homepage's copy of the product in step with what was just changed here.
  const update = (id: string, change: Partial<Product>) => {
    patch(id, change);
    ctx.setData((d) => ({ ...d, products: d.products.map((p) => (p.id === id ? { ...p, ...change } : p)) }));
  };

  /** Shows or hides a product on the website (and in Square, for a Square product). */
  const toggleVisible = async (p: Product) => {
    const next = !isShown(p);
    setVisibilityBusy((cur) => new Set(cur).add(p.id));
    try {
      await setVisible(p.id, next);
      update(p.id, { isVisible: next, state: next ? (p.status as AdminState) : "hidden" });
      ctx.flash(
        next ? "Shown on the website" : p.source === "manual" ? "Hidden from the website" : "Hidden from the website and in Square",
      );
      refresh();
      ctx.reload();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setVisibilityBusy((cur) => {
        const done = new Set(cur);
        done.delete(p.id);
        return done;
      });
    }
  };

  /** After "Zero & hide" or "Unarchive & show": our copy of the product matches what the server did. */
  const afterZeroHide = (p: Product) => (r: ZeroHideResult) => {
    const status = r.stock === 0 ? stockStatus(0, ctx.data.settings.low_stock_threshold) : p.status;
    update(p.id, {
      isVisible: r.visible,
      state: r.visible ? (status as AdminState) : "hidden",
      ...(r.stock === 0 ? { stockCount: 0, status } : {}),
    });
    refresh();
    ctx.reload();
  };

  const toggleFeatured = async (p: Product) => {
    const next = !p.isFeatured;
    update(p.id, { isFeatured: next });
    try {
      await patchProduct(ctx, p.id, { is_featured: next });
      ctx.flash(next ? "Featured on homepage" : "Removed from featured");
      refresh();
    } catch (e) {
      update(p.id, { isFeatured: !next });
      ctx.flash(errMsg(e));
    }
  };

  const onStock = (p: Product) => (stockCount: number | null) => {
    const status = stockStatus(stockCount, ctx.data.settings.low_stock_threshold);
    // Local only: the stock change is still being saved, so re-reading the list now could bring back the old number.
    update(p.id, { stockCount, status, ...(p.state === "in" || p.state === "low" || p.state === "out" ? { state: status } : {}) });
  };

  const from = total ? page * pageSize + 1 : 0;
  const to = page * pageSize + rows.length;
  const search = filters.q.trim();

  const empty =
    !data && !error ? (
      <div className="ad-skeletons" aria-hidden>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} height={60} />
        ))}
      </div>
    ) : error && !data ? (
      <Empty>
        {error}{" "}
        <button type="button" className="ad-link" onClick={refresh}>
          Try again
        </button>
      </Empty>
    ) : rows.length === 0 ? (
      <Empty>
        {filtered ? (
          <>
            {search ? (
              <>
                No products match “{search}”{activeFilterCount({ ...filters, q: "" }) ? " with these filters" : ""}.{" "}
              </>
            ) : (
              <>No products match these filters. </>
            )}
            <button type="button" className="ad-link" onClick={() => changeFilters(EMPTY_FILTERS)}>
              Clear {search ? "search and filters" : "filters"}
            </button>
            {search && (
              <div className="ad-muted ad-sm" style={{ marginTop: 6 }}>
                Tip: you can search by name, series, JAN, SKU or Square ID.
              </div>
            )}
          </>
        ) : (
          <>
            No products yet.{" "}
            <button type="button" className="ad-link" onClick={() => setAdding(true)}>
              Add one by hand
            </button>{" "}
            or run “Sync with Square”.
          </>
        )}
      </Empty>
    ) : null;

  return (
    <>
      <ProductFilters
        filters={filters}
        onFilters={changeFilters}
        sort={sort}
        onSort={changeSort}
        counts={counts}
        tree={tree}
        onAdd={() => setAdding(true)}
        compact={compact}
      />
      {selected.size > 0 && (
        <div className={`ad-bulk ${compact ? "is-sticky" : ""}`} role="region" aria-label="Bulk actions">
          <span>{selected.size} selected</span>
          <select className="sh-input" value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)} aria-label="Move to category">
            <option value="">Move to category…</option>
            <option value="none">— Remove from category —</option>
            {tree.flat.map((c) => (
              <option key={c.id} value={c.id}>
                {indentLabel(c)}
              </option>
            ))}
          </select>
          <button type="button" className="sh-btn ad-btn-sm" disabled={!bulkTarget || bulkBusy} onClick={bulkMove}>
            {bulkBusy ? "Moving…" : "Move"}
          </button>
          <button
            type="button"
            className="sh-btn sh-btn--ghost ad-btn-sm"
            onClick={() => setRedoing(true)}
            title="Gleamshelf, on the shop's computer, does these products again: photos, title, description, series and maker, category"
          >
            Redo with Gleamshelf
          </button>
          <button
            type="button"
            className="sh-btn ad-btn-sm"
            onClick={() => setLabelling(true)}
            title="Sticker sheets for the Cricut, with a barcode the cashier scans in Square"
          >
            Make labels
          </button>
          <button type="button" className="ad-link" onClick={() => setSelected(new Set())}>
            Clear
          </button>
          {!tree.flat.length && <span className="ad-muted ad-sm">Create categories first in the Categories screen.</span>}
        </div>
      )}
      {redoing && (
        <RedoDialog
          productIds={[...selected]}
          ctx={ctx}
          onClose={() => setRedoing(false)}
          onPhotos={() => {
            setRedoing(false);
            setImproving(true);
          }}
        />
      )}
      {improving && <ImprovePhotosDialog productIds={[...selected]} ctx={ctx} onClose={() => setImproving(false)} />}
      {labelling && <LabelsDialog productIds={rowOrder(rows, selected)} ctx={ctx} onClose={() => setLabelling(false)} />}
      <div className="ad-summary-line" aria-live="polite">
        <span>
          {data ? (total === 0 ? "No items" : `Showing ${from}–${to} of ${total} item${total === 1 ? "" : "s"}`) : "Loading…"}
          {filtered && counts ? ` (filtered from ${counts.total})` : ""}
          {total > 0 && !allMatchingSelected && (
            <>
              {" "}
              ·{" "}
              <button type="button" className="ad-link ad-select-all" disabled={selectingAll} onClick={selectAllMatching}>
                {selectingAll ? "Selecting…" : `Select all ${total}${filtered ? " matching" : ""}`}
              </button>
            </>
          )}
        </span>
        {counts?.lastSyncedAt && <span className="ad-muted">Square last synced {ago(counts.lastSyncedAt)}</span>}
      </div>
      {arranging && (
        <div className="ad-callout" role="status">
          <span>
            <b>Homepage order.</b>{" "}
            {canArrange
              ? `Use ▲ ▼ to rearrange. The first ${FRONT_PAGE_SLOTS} appear on the homepage, in this order; the rest wait their turn.`
              : loading
                ? "Loading…"
                : total === 0
                  ? "No featured products yet. Switch Featured on for a product to put it on the homepage."
                  : "Show more products per page (below) to see every featured product, then you can rearrange them."}
          </span>
        </div>
      )}
      <div ref={listRef} className={compact ? "ad-cards-wrap" : "ad-table-wrap"}>
        {compact ? (
          <div className={`ad-cards ${loading && data ? "is-loading" : ""}`} role="list" aria-label="Products" aria-busy={loading}>
            {rows.length > 0 && (
              <label className="ad-cards__all">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} /> Select all on this page
              </label>
            )}
            {empty}
            {rows.map((p, i) => (
              <ProductCardRow
                key={p.id}
                ctx={ctx}
                p={p}
                tree={tree}
                selected={selected.has(p.id)}
                open={openId === p.id}
                onSelect={() => toggleSelect(p.id)}
                onOpen={() => setOpenId(p.id)}
                onFeature={() => toggleFeatured(p)}
                onStock={onStock(p)}
                onMove={() => setMoving(p)}
                onToggleVisible={() => toggleVisible(p)}
                visibilityBusy={visibilityBusy.has(p.id)}
                onZeroHide={afterZeroHide(p)}
                arrange={
                  canArrange
                    ? { first: i === 0, last: i === rows.length - 1, busy: arrangeBusy, onMove: (d) => moveFront(i, d) }
                    : undefined
                }
              />
            ))}
          </div>
        ) : (
          <div
            className={`ad-table ad-table--products ${loading && data ? "is-loading" : ""}`}
            data-density={density}
            role="table"
            aria-label="Products"
            aria-busy={loading}
          >
            <div className="ad-tr ad-th" role="row">
              <span className="ad-checkcell">
                <input type="checkbox" checked={allSelected} aria-label="Select all on this page" onChange={toggleAll} />
              </span>
              <span />
              <SortHeader label="Product" k="name" sort={sort} onSort={changeSort} />
              <span>Source</span>
              <span className="c-cat">
                <SortHeader label="Category" k="category" sort={sort} onSort={changeSort} />
              </span>
              <SortHeader label="Price" k="price" sort={sort} onSort={changeSort} />
              <SortHeader label="Stock" k="stock" sort={sort} onSort={changeSort} />
              <SortHeader label="Status" k="status" sort={sort} onSort={changeSort} />
              <span className="c-rel">
                <SortHeader label="Release / order by" k="release" sort={sort} onSort={changeSort} />
              </span>
              <span className="c-upd">
                <SortHeader label="Added" k="created" sort={sort} onSort={changeSort} />
              </span>
              <span>On site</span>
              <span>Front page</span>
            </div>
            {empty}
            {rows.map((p, i) => {
              const st = STATE_META[p.state ?? "in"];
              const place = p.categoryId ? tree.path(p.categoryId).join(" › ") : (p.category ?? "—");
              return (
                <div
                  key={p.id}
                  role="row"
                  tabIndex={0}
                  className={`ad-tr ad-tr--click ${openId === p.id ? "is-selected" : ""} ${p.state === "retired" ? "is-retired" : ""}`}
                  title="Click to edit"
                  onClick={() => setOpenId(p.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && e.target === e.currentTarget) setOpenId(p.id);
                  }}
                >
                  <span className="ad-checkcell" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selected.has(p.id)}
                      onChange={() => toggleSelect(p.id)}
                      aria-label={`Select ${p.name}`}
                    />
                  </span>
                  <Thumb src={p.images[0]} />
                  <div className="ad-cell-main">
                    <div className="ad-strong ad-ellipsis">{p.name}</div>
                    <div className="ad-muted ad-sm ad-ellipsis">
                      {(p.variationCount ?? 0) > 1 && <span className="ad-tag-var">{p.variationCount} variations</span>}
                      {[p.series, p.janCode, p.sku].filter(Boolean).join(" · ") || ((p.variationCount ?? 0) > 1 ? "" : "—")}
                    </div>
                  </div>
                  <span onClick={(e) => e.stopPropagation()}>
                    <SourceBadge p={p} canMove={ctx.isOwner} onMove={() => setMoving(p)} />
                  </span>
                  <span className="ad-text2 ad-ellipsis c-cat" title={place}>
                    {place}
                  </span>
                  <span className="ad-strong">{p.priceCents == null ? "—" : money(p.priceCents)}</span>
                  <span className="ad-strong" style={{ color: p.state === "retired" || p.state === "hidden" ? undefined : st.color }}>
                    {p.source === "manual" && p.state !== "retired" ? (
                      <InlineStock ctx={ctx} p={p} onChange={onStock(p)} />
                    ) : p.stockCount == null ? (
                      "∞"
                    ) : (
                      p.stockCount
                    )}
                    {(p.alertsWaiting ?? 0) > 0 && (
                      <span className="ad-alert-pill" title={`${p.alertsWaiting} customer(s) waiting for a restock alert`}>
                        🔔 {p.alertsWaiting}
                      </span>
                    )}
                  </span>
                  <span>
                    <span className="sh-badge" style={{ background: st.color }} title={st.hint}>
                      {st.badge}
                    </span>
                  </span>
                  <span className="ad-text2 ad-sm c-rel">
                    {p.status === "pre" && p.state === "pre" ? `${monthLabel(p.releaseMonth)} · by ${dayLabel(p.orderByDate)}` : "—"}
                  </span>
                  <span className="ad-text2 ad-sm c-upd" title={addedLabel(p)?.title}>
                    {addedLabel(p)?.short ?? "—"}
                  </span>
                  <span className="ad-onsite" onClick={(e) => e.stopPropagation()}>
                    <VisibilityToggle p={p} busy={visibilityBusy.has(p.id)} onToggle={() => toggleVisible(p)} />
                    <ZeroHideButton
                      id={p.id}
                      name={p.name}
                      shown={isShown(p)}
                      source={p.source === "manual" ? "manual" : "square"}
                      retired={p.state === "retired"}
                      onDone={afterZeroHide(p)}
                      flash={ctx.flash}
                    />
                  </span>
                  <span className="ad-front" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className={`sh-toggle ${p.isFeatured ? "is-on" : ""}`}
                      aria-pressed={!!p.isFeatured}
                      aria-label={`${p.isFeatured ? "Remove" : "Put"} ${p.name} ${p.isFeatured ? "from" : "on"} the front page`}
                      title={p.isFeatured ? "On the front page. Click to remove" : "Click to put on the front page (it goes last)"}
                      onClick={() => toggleFeatured(p)}
                    />
                    <FrontRank p={p} />
                    {canArrange && (
                      <MoveArrows
                        name={p.name}
                        first={i === 0}
                        last={i === rows.length - 1}
                        busy={arrangeBusy}
                        onMove={(d) => moveFront(i, d)}
                      />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {total > 0 && (
        <div className="ad-pager">
          <label className="ad-muted ad-sm">
            Per page{" "}
            <select
              className="sh-input"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(0);
              }}
              aria-label="Items per page"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <span className="ad-pager__nav">
            <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" disabled={page === 0} onClick={() => setPage((n) => n - 1)}>
              ‹ Prev
            </button>
            <span className="ad-sm">
              Page {page + 1} of {pages}
            </span>
            <button
              type="button"
              className="sh-btn sh-btn--ghost ad-btn-sm"
              disabled={page + 1 >= pages}
              onClick={() => setPage((n) => n + 1)}
            >
              Next ›
            </button>
          </span>
        </div>
      )}
      <p className="ad-foot-note">
        Every item from Square is listed here, including ones that are hidden, sold out or deleted in Square (shown as Retired, kept so past
        orders still resolve). The Source column shows where each product lives: Square (its name, price, photos and stock are edited in
        Square) or our own database (fully editable here, with − / + for stock). Press “Move to Square” on a local product to create it in
        Square (it is checked first, and undone if anything is off) and free the space its photos use here. “On site” shows or hides a
        product on the website (a Square product is hidden in Square too), and the product always stays in the database.
      </p>
      {compact && selected.size > 0 && <div className="ad-bulk-spacer" aria-hidden />}
      {open && (
        <ProductDrawer
          key={open.id}
          ctx={ctx}
          p={open}
          onClose={() => {
            setOpenId(null);
            if (drawerDirty.current) {
              drawerDirty.current = false;
              refresh();
            }
          }}
          onSaved={(change) => {
            drawerDirty.current = true;
            update(open.id, change);
          }}
          onMove={() => setMoving(open)}
          onToggleVisible={() => toggleVisible(open)}
          visibilityBusy={visibilityBusy.has(open.id)}
          onZeroHide={afterZeroHide(open)}
        />
      )}
      {adding && (
        <AddProductDrawer
          ctx={ctx}
          onClose={() => {
            setAdding(false);
            refresh();
          }}
        />
      )}
      {moving && (
        <MoveToSquareDialog
          p={moving}
          flash={ctx.flash}
          onClose={() => setMoving(null)}
          onMoved={() => {
            setMoving(null);
            setOpenId(null);
            refresh();
            ctx.reload();
          }}
        />
      )}
    </>
  );
}

export function ProductDrawer({
  ctx,
  p,
  onClose,
  onSaved,
  onMove,
  onToggleVisible,
  visibilityBusy,
  onZeroHide,
}: {
  ctx: Ctx;
  p: Product;
  onClose: () => void;
  onSaved: (patch: Partial<Product>) => void;
  onMove: () => void;
  onToggleVisible: () => void;
  visibilityBusy: boolean;
  onZeroHide: (result: ZeroHideResult) => void;
}) {
  useEscape(onClose);
  const [form, setForm] = useState({
    availability: (p.availability ?? (p.status === "pre" ? "preorder" : "auto")) as Availability,
    release: p.releaseMonth?.slice(0, 7) ?? "",
    orderBy: p.orderByDate?.slice(0, 10) ?? "",
    compareAt: p.compareAtCents ? (p.compareAtCents / 100).toFixed(2) : "",
    maxPer: p.maxPerCustomer ? String(p.maxPerCustomer) : "",
    series: p.series ?? "",
    character: p.character ?? "",
    version: p.version ?? "",
    maker: p.manufacturer ?? "",
    line: p.productLine ?? "",
    type: p.productType ?? "",
    jan: p.janCode ?? "",
    condition: p.condition ?? "",
    boxCondition: p.boxCondition ?? "",
    photosShowBox: p.photosShowBox ?? false,
    categoryId: p.categoryId ?? "",
  });
  const manual = p.source === "manual";
  const [catalog, setCatalog] = useState({ name: p.name, price: (p.priceCents / 100).toFixed(2), stock: p.stockCount, photos: p.images });
  // for each photo edited here, the one it replaces: it takes over that one's alt text
  const [replaces, setReplaces] = useState<Record<string, string>>({});
  const [size, setSize] = useState(() => packedSizeForm(p));
  const [busy, setBusy] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const { list: seriesList } = useSeriesList();
  const characterNames = useCharacterSuggestions();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const squareUrl = `https://app.squareup.com/dashboard/items/library/${encodeURIComponent(p.id)}`;

  const save = async () => {
    const compare = form.compareAt.trim() ? Math.round(Number(form.compareAt) * 100) : null;
    const maxPer = form.maxPer.trim() ? Number(form.maxPer) : null;
    if (compare !== null && (!Number.isFinite(compare) || compare < 0)) {
      ctx.flash("Compare-at price must be a number");
      return;
    }
    if (maxPer !== null && (!Number.isInteger(maxPer) || maxPer < 1)) {
      ctx.flash("Max per customer must be a whole number");
      return;
    }
    if (form.availability === "preorder" && !form.orderBy) {
      ctx.flash("Pre-orders need an order-by date");
      return;
    }
    const packedSize = size && readPackedSize(size);
    if (size && !packedSize) {
      ctx.flash("The packed size needs whole numbers above 0, or blanks");
      return;
    }
    const priceCents = Math.round(Number(catalog.price) * 100);
    if (manual && (!catalog.name.trim() || !Number.isFinite(priceCents) || priceCents <= 0)) {
      ctx.flash("Name and a price above $0 are required");
      return;
    }
    setBusy(true);
    try {
      if (manual) {
        await api(`/admin/products/${encodeURIComponent(p.id)}/catalog`, {
          method: "PATCH",
          body: JSON.stringify({
            name: catalog.name.trim(),
            priceCents,
            stockCount: catalog.stock,
            imageUrls: catalog.photos,
            photoReplaces: Object.fromEntries(Object.entries(replaces).filter(([url]) => catalog.photos.includes(url))),
          }),
        });
      }
      if (manual) onSaved({ name: catalog.name.trim(), priceCents, stockCount: catalog.stock, images: catalog.photos });
      await patchProduct(ctx, p.id, {
        availability: form.availability,
        release_month: form.release ? `${form.release}-01` : "",
        order_by_date: form.orderBy || "",
        compare_at_cents: compare ?? "",
        max_per_customer: maxPer ?? "",
        series: form.series.trim(),
        character: form.character.trim(),
        product_version: form.version.trim(),
        manufacturer: form.maker.trim(),
        product_line: form.line.trim(),
        product_type: form.type.trim(),
        ...(isOn("productCondition") && {
          condition: form.condition,
          box_condition: form.boxCondition,
          photos_show_box: form.photosShowBox,
        }),
        jan_code: form.jan.trim(),
        category_id: form.categoryId || null,
        ...(packedSize && packedSizeColumns(packedSize)),
      });
      onSaved({
        availability: form.availability,
        releaseMonth: form.release || null,
        orderByDate: form.orderBy || null,
        compareAtCents: compare,
        maxPerCustomer: maxPer,
        series: form.series.trim() || null,
        character: form.character.trim() || null,
        version: form.version.trim() || null,
        manufacturer: form.maker.trim() || null,
        productLine: form.line.trim() || null,
        productType: form.type.trim() || null,
        condition: form.condition || null,
        boxCondition: form.boxCondition || null,
        photosShowBox: form.photosShowBox,
        janCode: form.jan.trim() || null,
        categoryId: form.categoryId || null,
        ...packedSize,
      });
      ctx.flash("Product saved");
      onClose();
      ctx.reload(); // status is derived server-side
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const archive = async () => {
    if (!confirmArchive) {
      setConfirmArchive(true);
      return;
    }
    setBusy(true);
    try {
      await api(`/admin/products/${encodeURIComponent(p.id)}`, { method: "DELETE" });
      ctx.setData((d) => ({ ...d, products: d.products.filter((x) => x.id !== p.id) }));
      ctx.flash(`${p.name} removed from the shop`);
      onClose();
    } catch (e) {
      ctx.flash(errMsg(e));
      setBusy(false);
    }
  };

  const notify = async () => {
    setNotifying(true);
    try {
      const res = await api<{ sent: number }>(`/admin/products/${encodeURIComponent(p.id)}/notify-restock`, { method: "POST" });
      onSaved({ alertsWaiting: 0 });
      ctx.flash(`Emailed ${res.sent} customer${res.sent === 1 ? "" : "s"}`);
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setNotifying(false);
    }
  };

  return (
    <>
      <div className="sh-overlay" onClick={onClose} />
      <aside className="sh-drawer" role="dialog" aria-modal="true" aria-label="Edit storefront details">
        <div className="sh-drawer__head">
          <span>Edit storefront details</span>
          <button type="button" className="sh-icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="sh-drawer__body">
          {manual ? (
            <section className="ad-manual">
              <div className="ad-between">
                <span className="ad-label" style={{ margin: 0 }}>
                  Product
                </span>
                <span className="ad-tag-manual">Added manually</span>
              </div>
              <PhotoUploader
                urls={catalog.photos}
                onChange={(photos, edited) => {
                  setCatalog((c) => ({ ...c, photos }));
                  // edited twice before a save: the shop only knows the first one
                  if (edited) setReplaces((r) => ({ ...r, [edited.to]: r[edited.from] ?? edited.from }));
                }}
                framing={{ productId: p.id, saved: p.images, flash: ctx.flash }}
              />
              <label className="ad-field">
                Name
                <input
                  className="sh-input"
                  value={catalog.name}
                  onChange={(e) => setCatalog((c) => ({ ...c, name: e.target.value }))}
                  maxLength={200}
                />
              </label>
              <label className="ad-field">
                Price (CAD)
                <div className="ad-money">
                  <span>$</span>
                  <input
                    className="sh-input"
                    inputMode="decimal"
                    value={catalog.price}
                    onChange={(e) => setCatalog((c) => ({ ...c, price: e.target.value.replace(/[^\d.]/g, "") }))}
                  />
                </div>
              </label>
              <div className="ad-field">
                Stock
                <StockField value={catalog.stock} onChange={(stock) => setCatalog((c) => ({ ...c, stock }))} />
              </div>
            </section>
          ) : (
            <div className="ad-summary">
              <Thumb src={p.images[0]} size={84} />
              <div>
                <div className="ad-strong" style={{ fontSize: 15, fontWeight: 800 }}>
                  {p.name}
                </div>
                <div className="ad-muted" style={{ fontSize: 13, marginTop: 2 }}>
                  {p.category ?? "Uncategorised"} · {money(p.priceCents)} · stock {p.stockCount == null ? "∞" : p.stockCount}
                </div>
                {(p.sku || p.syncedAt) && (
                  <div className="ad-muted ad-sm" style={{ marginTop: 2 }}>
                    {[p.sku && `SKU ${p.sku}`, p.syncedAt && `synced ${ago(p.syncedAt)}`].filter(Boolean).join(" · ")}
                  </div>
                )}
                <a
                  href={squareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="ad-link ad-sm"
                  style={{ display: "inline-block", marginTop: 6 }}
                >
                  Edit in Square ↗
                </a>
              </div>
            </div>
          )}
          {!manual && p.state !== "retired" && <SquarePhotos ctx={ctx} p={p} onChanged={(urls) => onSaved({ images: urls })} />}
          {!manual && p.state !== "retired" && <EbayListing ctx={ctx} productId={p.id} />}
          {manual && <ProductBackgroundSection ctx={ctx} itemId={p.id} images={p.images} cutouts={p.cutouts ?? []} />}
          {p.state !== "retired" && <ProductModel3D ctx={ctx} productId={p.id} name={p.name} />}
          <section className="ad-where" aria-label="Where this product lives">
            <div className="ad-where__row">
              <span className="ad-label" style={{ margin: 0 }}>
                Lives in
              </span>
              <SourceBadge p={p} canMove={ctx.isOwner} onMove={onMove} />
            </div>
            <div className="ad-where__row">
              <span className="ad-label" style={{ margin: 0 }}>
                On the website
              </span>
              <span className="ad-where__toggle">
                <VisibilityToggle p={p} busy={visibilityBusy} onToggle={onToggleVisible} />
                <span>{isShown(p) ? "Shown" : "Hidden"}</span>
              </span>
            </div>
            <div className="ad-where__row">
              <span className="ad-label" style={{ margin: 0 }}>
                Take off sale
              </span>
              <ZeroHideButton
                id={p.id}
                name={p.name}
                shown={isShown(p)}
                source={p.source === "manual" ? "manual" : "square"}
                retired={p.state === "retired"}
                onDone={onZeroHide}
                flash={ctx.flash}
              />
            </div>
            <div className="ad-muted ad-sm">
              {manual
                ? "Kept in our database. Move it to Square to manage it there and free the space its photos use here."
                : "Hiding it here hides it in Square too, so the cashier tool won't offer it either."}
            </div>
          </section>
          {(p.state === "retired" || p.state === "unavailable") && (
            <div className="ad-callout">
              <span>
                <b>{STATE_META[p.state].label}.</b> {STATE_META[p.state].hint}
              </span>
            </div>
          )}
          {(p.variations?.length ?? 0) > 1 && (
            <section className="ad-vars" aria-label="Variations">
              <div className="ad-label" style={{ margin: 0 }}>
                Variations ({p.variations?.length})
              </div>
              {p.variations?.map((v) => (
                <div key={v.id} className="ad-vars__row">
                  <span className="ad-ellipsis">
                    <b>{v.name || "Regular"}</b>
                    {v.isDefault && (
                      <span className="ad-tag-var" style={{ marginLeft: 6 }}>
                        Default
                      </span>
                    )}
                    {!v.sellable && (
                      <span className="ad-tag-var" style={{ marginLeft: 6 }}>
                        Not for sale
                      </span>
                    )}
                  </span>
                  <span className="ad-muted ad-sm ad-ellipsis">{v.sku ?? "no SKU"}</span>
                  <span>{money(v.priceCents)}</span>
                  <span>{v.stockCount == null ? "∞" : v.stockCount}</span>
                </div>
              ))}
              <div className="ad-muted ad-sm">The storefront sells the default variation. Manage the others in Square.</div>
            </section>
          )}
          {(() => {
            const compare = form.compareAt.trim() ? Math.round(Number(form.compareAt) * 100) : null;
            const liveStock = manual ? catalog.stock : p.stockCount;
            const livePrice = manual ? Math.round(Number(catalog.price) * 100) || 0 : p.priceCents;
            const preview: Product = {
              ...p,
              ...(manual ? { name: catalog.name || p.name, images: catalog.photos, priceCents: livePrice, stockCount: liveStock } : {}),
              category: form.categoryId
                ? (ctx.data.categories.find((c) => c.id === form.categoryId)?.name ?? null)
                : p.categoryId
                  ? null
                  : p.category,
              series: form.series.trim() || null,
              character: form.character.trim() || null,
              version: form.version.trim() || null,
              productType: form.type.trim() || null,
              janCode: form.jan.trim() || null,
              compareAtCents: compare && Number.isFinite(compare) ? compare : null,
              releaseMonth: form.release || null,
              orderByDate: form.orderBy || null,
              status: previewStatus(form.availability, liveStock, form.orderBy || null, ctx.data.settings.low_stock_threshold),
            };
            return form.availability === "hidden" ? (
              <div className="ad-callout">
                <span>Hidden products don't appear anywhere on the storefront.</span>
              </div>
            ) : (
              <StorefrontPreview label="Storefront preview · updates as you edit">
                <div className="ad-preview__card">
                  <ProductCard p={preview} a={PREVIEW_ACTIONS} />
                </div>
                <div className="ad-preview__meta">
                  <span>
                    <b>Shoppers see:</b> {statusLabel(preview)}
                  </span>
                  {discountPct(preview) > 0 && (
                    <span>
                      Shows a <b>-{discountPct(preview)}%</b> sale chip and appears under <b>Sale</b>.
                    </span>
                  )}
                  {preview.status === "pre" && (
                    <span>
                      Appears in <b>New pre-orders</b>
                      {form.orderBy ? ` until ${dayLabel(form.orderBy)}` : ""}.
                    </span>
                  )}
                  {p.isFeatured && <span>Featured: listed first in the catalog.</span>}
                </div>
              </StorefrontPreview>
            );
          })()}
          <CategorySelect
            ctx={ctx}
            label="Shop category"
            value={form.categoryId || null}
            onChange={(id) => setForm((f) => ({ ...f, categoryId: id ?? "" }))}
          />
          <label className="ad-field">
            Availability
            <select className="sh-input" value={form.availability} onChange={set("availability")}>
              <option value="auto">Auto (from Square stock)</option>
              <option value="preorder">Pre-order</option>
              <option value="hidden">Hidden</option>
            </select>
          </label>
          <div className="ad-grid2">
            <label className="ad-field">
              Release month
              <input className="sh-input" type="month" value={form.release} onChange={set("release")} />
            </label>
            <label className="ad-field">
              Order-by date
              <input className="sh-input" type="date" value={form.orderBy} onChange={set("orderBy")} />
            </label>
            <label className="ad-field">
              Compare-at price
              <input
                className="sh-input"
                inputMode="decimal"
                placeholder="e.g. 199.00"
                value={form.compareAt}
                onChange={set("compareAt")}
              />
            </label>
            <label className="ad-field">
              Max per customer
              <input className="sh-input" inputMode="numeric" placeholder="No limit" value={form.maxPer} onChange={set("maxPer")} />
            </label>
            <SeriesSelect value={form.series} onChange={(name) => setForm((f) => ({ ...f, series: name }))} list={seriesList} />
            <label className="ad-field">
              <span className="ad-field__top">
                Character <small>optional</small>
              </span>
              <input
                className="sh-input"
                maxLength={120}
                list="ad-character-suggestions"
                placeholder="e.g. Hatsune Miku"
                value={form.character}
                onChange={set("character")}
              />
              <datalist id="ad-character-suggestions">
                {characterNames.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              <small className="ad-muted">Pick a name already in use when one fits, so a character is spelled one way.</small>
            </label>
            <label className="ad-field">
              <span className="ad-field__top">
                Version <small>optional</small>
              </span>
              <input className="sh-input" maxLength={80} placeholder="e.g. Flower Dress" value={form.version} onChange={set("version")} />
              <small className="ad-muted">The version its box names. A figure's card reads "Character, Version".</small>
            </label>
            <label className="ad-field">
              Maker
              <input className="sh-input" maxLength={120} placeholder="e.g. Banpresto" value={form.maker} onChange={set("maker")} />
            </label>
            <label className="ad-field">
              Product line
              <input className="sh-input" maxLength={120} placeholder="e.g. Relax Time" value={form.line} onChange={set("line")} />
            </label>
            <label className="ad-field">
              Product type
              <input
                className="sh-input"
                maxLength={60}
                list={PRODUCT_TYPES_LIST}
                placeholder="e.g. Prize Figure"
                value={form.type}
                onChange={set("type")}
              />
              <ProductTypeOptions />
            </label>
            {isOn("productCondition") && (
              <>
                <ConditionFields
                  condition={form.condition}
                  boxCondition={form.boxCondition}
                  onChange={(picked) => setForm((f) => ({ ...f, ...picked }))}
                />
                <BoxPhotosCheck checked={form.photosShowBox} onChange={(photosShowBox) => setForm((f) => ({ ...f, photosShowBox }))} />
              </>
            )}
            <label className="ad-field">
              JAN code
              <input className="sh-input" inputMode="numeric" value={form.jan} onChange={set("jan")} />
            </label>
          </div>
          {size && (
            <ProductShipping
              productId={p.id}
              size={size}
              onChange={setSize}
              unsaved={
                JSON.stringify(size) !== JSON.stringify(packedSizeForm(p)) ||
                form.categoryId !== (p.categoryId ?? "") ||
                (manual && Math.round(Number(catalog.price) * 100) !== p.priceCents)
              }
            />
          )}
          {isOn("rewards") && <ProductPoints productId={p.id} isOwner={ctx.isOwner} />}
          {p.alertsWaiting !== undefined && (
            <div className="ad-callout">
              <span>
                <b>{p.alertsWaiting}</b> customer{p.alertsWaiting === 1 ? "" : "s"} waiting for restock
              </span>
              <button type="button" className="ad-link" disabled={!p.alertsWaiting || notifying} onClick={notify}>
                {notifying ? "Sending…" : "Email them"}
              </button>
            </div>
          )}
        </div>
        <div className="sh-drawer__foot">
          {manual && (
            <button type="button" className="sh-btn sh-btn--danger" style={{ marginRight: "auto" }} onClick={archive} disabled={busy}>
              {confirmArchive ? "Confirm remove" : "Remove from shop"}
            </button>
          )}
          <button type="button" className="sh-btn sh-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="sh-btn" onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </aside>
    </>
  );
}

// ================================================================ Orders
// The Orders list is OrdersScreen.tsx (pages, refresh, batch slips, export); one order's drawer is here.
const CARRIERS = ["Canada Post", "UPS", "Purolator", "FedEx", "USPS", "Other"];

export function OrderDrawer({ ctx, o, onClose }: { ctx: Ctx; o: Order; onClose: () => void }) {
  const [tracking, setTracking] = useState(o.tracking_number ?? "");
  const [carrier, setCarrier] = useState(o.carrier ?? "Canada Post");
  const [busy, setBusy] = useState<"" | "ship" | "refund" | "slip">("");
  const [confirmRefund, setConfirmRefund] = useState(false);
  // the order's one status and what can be done with it are the server's (orderStage.ts): never Mark shipped or tracking for a pickup,
  // never Refund or Mark shipped on a cancelled or fully refunded order
  const stage = (o as StagedOrder).stage;
  const canShip = can(o, "ship");
  const canRefund = can(o, "refund");
  const refunded = refundedOf(o);
  const provider = o.provider === "square" ? "Square" : "PayPal";
  const label = unusedLabel(o, useShippingLabel(o).data?.label);
  const patchOrder = (patch: Partial<StagedOrder>) =>
    ctx.setData((d) => ({ ...d, orders: d.orders.map((x) => (x.id === o.id ? { ...x, ...patch } : x)) }));
  /** Shows a change at once, then reads the order again, so its stage and actions are the server's after every step. */
  const update = (patch: Partial<StagedOrder>) => {
    patchOrder(patch);
    api<{ order: StagedOrder }>(`/admin/orders/${o.id}`)
      .then((r) => patchOrder(r.order))
      .catch(() => undefined);
  };

  const fillFromLabel = useCallback((labelCarrier: string, trackingNumber: string) => {
    setCarrier(labelCarrier);
    setTracking(trackingNumber);
  }, []);

  const ship = async () => {
    if (!tracking.trim()) {
      ctx.flash("Add a tracking number first");
      return;
    }
    setBusy("ship");
    try {
      await api(`/admin/orders/${o.id}/ship`, { method: "POST", body: JSON.stringify({ trackingNumber: tracking.trim(), carrier }) });
      update({ status: "shipped", tracking_number: tracking.trim(), carrier, shipped_at: new Date().toISOString() });
      ctx.flash(`Order #${o.id} marked shipped`);
      onClose();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const refund = async () => {
    if (!confirmRefund) {
      setConfirmRefund(true);
      return;
    }
    setBusy("refund");
    try {
      const res = await api<{ status: Order["status"]; customerEmailed?: boolean }>(`/admin/orders/${o.id}/refund`, {
        method: "POST",
        body: "{}",
      });
      update({ status: res.status });
      ctx.flash(
        `Refund issued via ${provider}${res.customerEmailed ? " · customer emailed" : " · no email sent (check the email settings)"}${label ? ` · ${voidLabelWords(label)}` : ""}`,
      );
      if (!label) onClose();
    } catch (e) {
      ctx.flash(refundErrorToast(e));
      setConfirmRefund(false);
    } finally {
      setBusy("");
    }
  };

  const packingSlip = async () => {
    const win = window.open("", "_blank");
    if (!win) {
      ctx.flash("Allow pop-ups to open the packing slip");
      return;
    }
    setBusy("slip");
    try {
      const html = (await api<{ html: string }>(`/admin/orders/${o.id}/packing-slip`)).html;
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
    } catch (e) {
      win.close();
      ctx.flash(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <Drawer
      title={`Order #${o.id}`}
      onClose={onClose}
      footerSpread
      footer={
        <>
          {isOn("orderRefundTools") ? (
            <OrderMoneyActions
              order={o}
              label={label}
              isOwner={ctx.isOwner}
              disabled={busy !== ""}
              flash={ctx.flash}
              update={update}
              onClose={onClose}
            />
          ) : (
            canRefund && (
              <button
                type="button"
                className="sh-btn sh-btn--danger"
                onClick={refund}
                disabled={!ctx.isOwner || busy !== ""}
                title={!ctx.isOwner ? "Only the owner can issue refunds" : undefined}
              >
                {busy === "refund" ? "Refunding…" : confirmRefund ? `Confirm refund ${money(o.total_cents)}` : "Refund"}
              </button>
            )
          )}
          <div className="ad-row-gap">
            <button type="button" className="sh-btn sh-btn--ghost" onClick={packingSlip} disabled={busy !== ""}>
              Packing slip
            </button>
            {canShip && (
              <button type="button" className="sh-btn" onClick={ship} disabled={busy !== ""}>
                {busy === "ship" ? "Saving…" : "Mark shipped"}
              </button>
            )}
          </div>
        </>
      }
    >
      <div className="ad-between">
        <OrderStageBadge order={o} />
        <span className="ad-muted" style={{ fontSize: 13 }}>
          {shopDate(o.created_at)} · via {provider}
        </span>
      </div>
      <PaymentNotice o={o} />
      <div>
        <div className="ad-label">Customer</div>
        <div className="ad-strong">{customerName(o)}</div>
        <div className="ad-text2" style={{ fontSize: 13.5 }}>
          <a href={`mailto:${o.billing_email}`}>{o.billing_email}</a>
        </div>
        <div className="ad-text2" style={{ fontSize: 13.5, marginTop: 4 }}>
          {addressLine(o)}
        </div>
        {o.shipping_address?.phone && (
          <div className="ad-text2" style={{ fontSize: 13.5 }}>
            <a href={`tel:${o.shipping_address.phone}`}>{o.shipping_address.phone}</a>
          </div>
        )}
        {o.billing_address && addressLine({ ...o, shipping_address: o.billing_address }) !== addressLine(o) && (
          <div className="ad-muted" style={{ fontSize: 12.5, marginTop: 6 }}>
            Billing: {addressLine({ ...o, shipping_address: o.billing_address })}
          </div>
        )}
      </div>
      <OrderPickupAndGift o={o} flash={ctx.flash} update={update} />
      <div>
        <div className="ad-label">Items</div>
        {(o.order_items ?? []).map((it) => (
          <div key={it.id} className="ad-item">
            <Thumb src={it.image_url} size={40} />
            <span style={{ flex: 1 }}>
              {it.name}
              {it.is_preorder && <span className="ad-pre-tag">Pre-order</span>}
            </span>
            <span className="ad-muted">× {it.quantity}</span>
            <span className="ad-strong">{money(it.unit_price_cents * it.quantity)}</span>
          </div>
        ))}
        {!!o.discount_cents && (
          <div className="ad-between ad-text2" style={{ paddingTop: 10, fontSize: 13.5 }}>
            <span>Discount{o.discount_code ? ` (${o.discount_code})` : ""}</span>
            <span>−{money(o.discount_cents)}</span>
          </div>
        )}
        {o.free_shipping_code && (
          <div className="ad-between ad-text2" style={{ paddingTop: 10, fontSize: 13.5 }}>
            <span>Code ({o.discount_code})</span>
            <span>Free shipping</span>
          </div>
        )}
        <div className="ad-between ad-text2" style={{ paddingTop: 10, fontSize: 13.5 }}>
          <span>{pickupLabel(o) ?? `Shipping (${o.shipping_method === "express" ? "Express" : "Standard"})`}</span>
          <span>{o.shipping_cents ? money(o.shipping_cents) : "Free"}</span>
        </div>
        {o.tax_cents > 0 && (
          <div className="ad-between ad-text2" style={{ paddingTop: 6, fontSize: 13.5 }}>
            <span>Tax</span>
            <span>{money(o.tax_cents)}</span>
          </div>
        )}
        <div className="ad-between" style={{ paddingTop: 6, fontWeight: 800, fontSize: 16 }}>
          <span>Total</span>
          <span>{money(o.total_cents)}</span>
        </div>
        {isOn("orderRefundTools") && <RefundedSoFar order={o} />}
      </div>
      {(stage === "cancelled" || stage === "refunded") && (
        <div className="ad-callout">
          <span>
            <b>{stage === "cancelled" ? "Cancelled" : "Refunded"}</b>
            {refunded > 0
              ? ` · ${money(refunded)} refunded to the buyer`
              : o.status === "cancelled"
                ? cancelledUnpaidWords(o) // let go unpaid: never paid, or while its payment was unanswered (orderPayment.ts)
                : " · refunded before amounts were recorded here"}
          </span>
        </div>
      )}
      {isOn("shippingLabels") && <OrderLabel o={o} isOwner={ctx.isOwner} flash={ctx.flash} onLabel={fillFromLabel} />}
      {isPickupOrder(o) ? null : o.status === "shipped" && o.tracking_number ? (
        <div className="ad-callout">
          <span>
            Shipped with <b>{o.carrier ?? "carrier"}</b> · {o.tracking_number}
          </span>
        </div>
      ) : canShip ? (
        <div className="ad-grid2 ad-grid2--track">
          <label className="ad-field">
            Carrier
            <select className="sh-input" value={carrier} onChange={(e) => setCarrier(e.target.value)}>
              {(CARRIERS.includes(carrier) ? CARRIERS : [...CARRIERS, carrier]).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="ad-field">
            Tracking number
            <input
              className="sh-input"
              placeholder="Canada Post / UPS tracking"
              value={tracking}
              onChange={(e) => setTracking(e.target.value)}
            />
          </label>
        </div>
      ) : null}
    </Drawer>
  );
}

// ================================================================ Homepage
/** An ad's fields as the API names them (spin-hobby-server slide.dto.ts). */
const SLIDE_FIELDS: Record<string, string> = {
  headline: "headline",
  subheading: "subheading",
  image_url: "imageUrl",
  photo_focus: "photoFocus",
  link_url: "linkUrl",
  is_visible: "isVisible",
  sort_order: "sortOrder",
  label: "label",
  button_text: "buttonText",
  starts_at: "startsAt",
  ends_at: "endsAt",
  event_id: "eventId",
  backdrop: "backdrop",
  product_ids: "productIds",
};
export function HomepageScreen({ ctx }: { ctx: Ctx }) {
  const slides = ctx.data.slides;
  const setSlides = (next: HeroSlide[]) => ctx.setData((d) => ({ ...d, slides: next }));
  const featured = ctx.data.products.filter((p) => p.isFeatured).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  // Only the fields that changed are sent, and the list is updated from its latest state. Two saves close together (leaving a text
  // field by clicking a button saves both) used to each send the whole ad as it was before the other, so one undid the other
  // (seen on staging 2026-11-24: clearing the label and picking "Product photos" left the old pictures).
  const saveSlide = async (s: HeroSlide, patch: Partial<HeroSlide>) => {
    ctx.setData((d) => ({ ...d, slides: d.slides.map((x) => (x.id === s.id ? { ...x, ...patch } : x)) }));
    if (s.id.startsWith("default-")) return;
    const sent = Object.fromEntries(
      Object.entries(patch).flatMap(([key, value]) => (SLIDE_FIELDS[key] ? [[SLIDE_FIELDS[key], value ?? null]] : [])),
    );
    try {
      await api(`/admin/homepage/slides/${s.id}`, { method: "PUT", body: JSON.stringify(sent) });
      ctx.flash("Ad saved");
    } catch (e) {
      ctx.flash(errMsg(e));
      // the event decides whether the ad reads "Showing now", so a refused choice goes back to what the shop still has
      if ("event_id" in patch)
        ctx.setData((d) => ({ ...d, slides: d.slides.map((x) => (x.id === s.id ? { ...x, event_id: s.event_id } : x)) }));
    }
  };

  const move = async (i: number, dir: number) => {
    const j = i + dir;
    if (j < 0 || j >= slides.length) return;
    const next = [...slides];
    [next[i], next[j]] = [next[j], next[i]];
    setSlides(next.map((s, k) => ({ ...s, sort_order: k })));
    try {
      await api("/admin/homepage/slides/reorder", { method: "PUT", body: JSON.stringify({ ids: next.map((s) => s.id) }) });
    } catch (e) {
      ctx.flash(errMsg(e));
      ctx.reload();
    }
  };

  const addSlide = async () => {
    const draft = {
      headline: "New ad headline",
      subheading: "One line under it",
      image_url: null,
      link_url: null,
      is_visible: false,
      sort_order: slides.length,
    };
    try {
      const res = await api<{ slide: HeroSlide }>("/admin/homepage/slides", {
        method: "POST",
        body: JSON.stringify({ headline: draft.headline, subheading: draft.subheading, isVisible: false, sortOrder: draft.sort_order }),
      });
      setSlides([...slides, res.slide]);
      ctx.flash("Ad added (hidden until you switch it on)");
    } catch (e) {
      ctx.flash(errMsg(e));
    }
  };

  const removeSlide = async (s: HeroSlide) => {
    setSlides(slides.filter((x) => x.id !== s.id));
    try {
      await api(`/admin/homepage/slides/${s.id}`, { method: "DELETE" });
      ctx.flash("Ad removed");
    } catch (e) {
      ctx.flash(errMsg(e));
      ctx.reload();
    }
  };

  // What shoppers see now: switched on, inside its dates and not waiting for its event, with the pictures the shop would put behind
  // each (adRules.ts).
  const savedEvents = ctx.data.events.filter(isSavedEvent);
  const liveSlides = slides.filter((sl) => sl.is_visible && adTiming(sl) === "live" && !eventHold(sl, savedEvents));
  const recent = useMemo(
    () =>
      ctx.data.products
        .filter((p) => p.images.length > 0 && ["in", "low", "pre"].includes(String(p.status)))
        .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))),
    [ctx.data.products],
  );
  // face points marked in this screen, by product, so the preview shows them at once (the shop sends them on the home page)
  const [faces, setFaces] = useState<Record<string, Record<string, PhotoFrame>>>({});
  const onFaces = useCallback(
    (productId: string, focus: Record<string, PhotoFrame>) => setFaces((f) => ({ ...f, [productId]: focus })),
    [],
  );
  const visibleSlides = useMemo((): BannerAd[] => {
    const framed = (products: Product[]) => products.map((p) => (faces[p.id] ? { ...p, focus: faces[p.id] } : p));
    const welcome = ctx.data.previewSlides.filter(isWelcomeAd).flatMap((sl) => sl.products ?? []);
    const hero = liveSlides.length ? null : productsHero(framed([...welcome, ...recent]));
    if (hero) return [hero];
    const shown = liveSlides.length ? liveSlides : ctx.data.previewSlides;
    const dealt = dealBackdrops(shown, ctx.data.products, recent);
    return shown.map((sl, i) => ({ ...sl, products: framed(dealt[i]) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slides, ctx.data.events, ctx.data.previewSlides, ctx.data.products, recent, faces]);
  const showsProductsHero = visibleSlides[0]?.id === PRODUCTS_HERO_ID;
  const { closingSoon, maxDiscountPct: maxOff } = ctx.data.promos;

  const moveFeatured = async (i: number, dir: number) => {
    const j = i + dir;
    if (j < 0 || j >= featured.length) return;
    const next = [...featured];
    [next[i], next[j]] = [next[j], next[i]];
    const order = new Map(next.map((p, k) => [p.id, k + 1]));
    ctx.setData((d) => ({ ...d, products: d.products.map((p) => (order.has(p.id) ? { ...p, sortOrder: order.get(p.id) } : p)) }));
    try {
      await api("/admin/products/front-page-order", { method: "PUT", body: JSON.stringify({ ids: next.map((p) => p.id) }) });
    } catch (e) {
      ctx.flash(errMsg(e));
      ctx.reload();
    }
  };

  return (
    <>
      <StorefrontPreview
        label={
          liveSlides.length
            ? `Home page banner · ${liveSlides.length} ad${liveSlides.length === 1 ? "" : "s"} showing now`
            : `Home page banner · no ad is showing, so ${showsProductsHero ? "a few items in stock" : "the default welcome ads"} show`
        }
        className="ad-preview--hero"
      >
        <HeroRow
          key={visibleSlides.map((sl) => sl.id).join("|") + JSON.stringify(faces)}
          slides={visibleSlides}
          currency="CAD"
          closingSoon={closingSoon}
          maxOff={maxOff}
          onPreorders={() => {}}
          onSale={() => {}}
        />
      </StorefrontPreview>
      <ThemePicker ctx={ctx} />
      <PageLayoutCard ctx={ctx} />
      <div className="ad-two">
        <Card
          title={`Banner ads · ${slides.length} of ${MAX_ADS}`}
          action={
            <button
              type="button"
              className="sh-btn ad-btn-sm"
              onClick={addSlide}
              disabled={slides.length >= MAX_ADS}
              title={slides.length >= MAX_ADS ? `The banner holds at most ${MAX_ADS} ads. Remove one first.` : undefined}
            >
              + Add ad
            </button>
          }
        >
          <p className="ad-muted ad-sm ad-ads__help">
            The big banner at the top of the home page. Shoppers see these one at a time, in this order, and can switch with the arrows. The
            first ad is seen the most, so put the most important one first. Each ad can have a button, dates to show between, and its own
            pictures behind it.
          </p>
          {liveSlides.length > SEEN_ADS && (
            <p className="ad-muted ad-sm ad-ads__help">
              {liveSlides.length} ads are showing at once. Few shoppers stay long enough to see the ones after the first {SEEN_ADS}.
            </p>
          )}
          {slides.length === 0 && (
            <Empty>
              No ads yet. The home page shows {showsProductsHero ? "a few items in stock" : "its default welcome ads"} until you add one.
            </Empty>
          )}
          {slides.map((s, i) => (
            <SlideRow
              key={s.id}
              s={s}
              first={i === 0}
              last={i === slides.length - 1}
              onMove={(d) => move(i, d)}
              events={savedEvents}
              products={ctx.data.products}
              onFaces={onFaces}
              onSave={(patch) => saveSlide(s, patch)}
              onRemove={() => removeSlide(s)}
            />
          ))}
        </Card>
        <div className="ad-stack">
          <Card
            title={
              <>
                Featured products{" "}
                <span className="ad-muted" style={{ fontWeight: 600, fontSize: 13 }}>
                  · toggle in Products
                </span>
              </>
            }
          >
            {featured.length === 0 ? (
              <Empty>No featured products. Switch on “Featured” in Products.</Empty>
            ) : (
              featured.map((p, i) => (
                <div key={p.id} className="ad-line">
                  <span className="ad-slide__order ad-slide__order--row">
                    <button type="button" onClick={() => moveFeatured(i, -1)} disabled={i === 0} aria-label={`Move ${p.name} up`}>
                      ▲
                    </button>
                    <button
                      type="button"
                      onClick={() => moveFeatured(i, 1)}
                      disabled={i === featured.length - 1}
                      aria-label={`Move ${p.name} down`}
                    >
                      ▼
                    </button>
                  </span>
                  <span
                    className="ad-muted"
                    style={{ fontWeight: 800, width: 18 }}
                    title={i < FRONT_PAGE_SLOTS ? undefined : `The homepage only shows the first ${FRONT_PAGE_SLOTS}`}
                  >
                    {i + 1}
                  </span>
                  <span className="ad-line__main">{p.name}</span>
                  <span className="ad-strong">{money(p.priceCents)}</span>
                </div>
              ))
            )}
            <div className="ad-muted ad-sm" style={{ padding: "10px 18px" }}>
              The first {FRONT_PAGE_SLOTS} appear on the homepage in this order, and all of them come first when shoppers browse the
              catalog. Arrange them in Products with the Featured filter, or here.
            </div>
          </Card>
          <EventsCard ctx={ctx} />
          {(isOn("eventsBand") || isOn("soldBoothPhotos") || isOn("organizerPage")) && <BoothPhotosCard flash={ctx.flash} />}
          <GlossaryCard flash={ctx.flash} />
        </div>
      </div>
    </>
  );
}

/** A day ("2026-12-01") as the moment it starts or ends on the shop's clock, and back. */
const dayStart = (day: string) => shopDayStartIso(day);
const dayEnd = (day: string) => shopDayEndIso(day);
const dayOf = (at: string | null | undefined) => (at ? shopDay(new Date(at)) : "");
const BACKDROPS: { value: AdBackdrop; label: string; help: string }[] = [
  { value: "products", label: "Product photos", help: "The shop picks recent products with photos. Nothing to keep up to date." },
  { value: "photo", label: "My photo", help: "One photo you upload, for example the booth at an event." },
  { value: "chosen", label: "Products I pick", help: "Pick the products to show, to promote a series. Up to five show at once." },
];

export function SlideRow({
  s,
  first,
  last,
  events,
  products,
  onFaces,
  onMove,
  onSave,
  onRemove,
}: {
  s: HeroSlide;
  first: boolean;
  last: boolean;
  events: StoreEvent[];
  products: Product[];
  /** Tells the screen a product's face points (loaded, or just saved), for the preview. */
  onFaces: (productId: string, focus: Record<string, PhotoFrame>) => void;
  onMove: (d: number) => void;
  onSave: (patch: Partial<HeroSlide>) => void;
  onRemove: () => void;
}) {
  const [headline, setHeadline] = useState(s.headline);
  const [sub, setSub] = useState(s.subheading ?? "");
  const [link, setLink] = useState(s.link_url ?? "");
  const [badLink, setBadLink] = useState(false);
  const [label, setLabel] = useState(s.label ?? "");
  const [button, setButton] = useState(s.button_text ?? "");
  const [find, setFind] = useState("");
  /** Saves the link as the server stores it (its spaces encoded), or says why not: the server refuses the same ones (slide.dto.ts there). */
  const saveLink = () => {
    const typed = link.trim();
    if (typed === (s.link_url ?? "")) return;
    const next = typed.replace(/ /g, "%20");
    if (next && !announcementHref(next)) return setBadLink(true);
    setLink(next);
    onSave({ link_url: next || null });
  };
  const backdrop: AdBackdrop = s.backdrop ?? (s.image_url ? "photo" : "products");
  const picked = s.product_ids ?? [];
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const words = find.trim().toLowerCase();
  const found = useMemo(
    () =>
      words.length < 2
        ? []
        : products
            .filter((p) => !picked.includes(p.id) && `${p.name} ${p.series ?? ""} ${p.character ?? ""}`.toLowerCase().includes(words))
            .slice(0, 8),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [words, products, picked.join("|")],
  );
  // the picked product whose face is being marked; the points already saved for the picked ones are loaded for the preview
  const [facing, setFacing] = useState<string | null>(null);
  // the ad's own photo while the point to keep in view is being marked on it
  const [framing, setFraming] = useState<string | null>(null);
  const pickedKey = picked.join("|");
  useEffect(() => {
    if (backdrop !== "chosen") return;
    for (const id of pickedKey ? pickedKey.split("|") : [])
      loadFocus(id)
        .then((focus) => Object.keys(focus).length && onFaces(id, focus))
        .catch(() => undefined); // without them the preview shows the shop's guess
  }, [backdrop, pickedKey, onFaces]);
  const timing = adTiming(s);
  const hold = eventHold(s, events);
  const live = s.is_visible && timing === "live" && !hold;
  // the event comes before the first day: it needs someone to act, the day comes by itself
  const state = !s.is_visible
    ? "Hidden"
    : timing === "ended"
      ? `Ended ${dayOf(s.ends_at)}: no longer showing`
      : (hold ?? (timing === "waiting" ? `Waiting: shows from ${dayOf(s.starts_at)}` : "Showing now"));
  const saveDates = (starts: string | null, ends: string | null) => {
    if (starts && ends && new Date(ends) <= new Date(starts)) return window.alert("The last day must be after the first day.");
    onSave({ starts_at: starts, ends_at: ends });
  };
  return (
    <div className={`ad-slide ad-ads ${live ? "" : "is-off"}`}>
      <div className="ad-slide__order">
        <button type="button" onClick={() => onMove(-1)} disabled={first} aria-label="Move up">
          ▲
        </button>
        <button type="button" onClick={() => onMove(1)} disabled={last} aria-label="Move down">
          ▼
        </button>
      </div>
      <div className="ad-slide__fields">
        <span className={`ad-ads__state ${live ? "is-live" : ""}`}>{state}</span>
        <div className="ad-slide__urls">
          <input
            className="sh-input ad-slide__sub"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            aria-label="Small label above the headline"
            placeholder="Small label (optional), e.g. Pre-orders"
            maxLength={40}
            onBlur={() => label.trim() !== (s.label ?? "") && onSave({ label: label.trim() || null })}
          />
        </div>
        <input
          className="sh-input ad-slide__headline"
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
          aria-label="Headline"
          maxLength={160}
          onBlur={() => headline.trim() && headline !== s.headline && onSave({ headline: headline.trim() })}
        />
        <input
          className="sh-input ad-slide__sub"
          value={sub}
          onChange={(e) => setSub(e.target.value)}
          aria-label="One line under the headline"
          placeholder="One line under the headline"
          maxLength={300}
          onBlur={() => sub !== (s.subheading ?? "") && onSave({ subheading: sub || null })}
        />
        <div className="ad-slide__urls">
          <input
            className="sh-input ad-slide__sub"
            value={button}
            onChange={(e) => setButton(e.target.value)}
            aria-label="Button text"
            placeholder="Button text (optional), e.g. Shop now"
            maxLength={40}
            onBlur={() => button.trim() !== (s.button_text ?? "") && onSave({ button_text: button.trim() || null })}
          />
          <input
            className="sh-input ad-slide__sub"
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              setBadLink(false);
            }}
            aria-label="Where the ad goes when clicked"
            aria-invalid={badLink}
            placeholder="Link, e.g. /shop?series=Re:Zero"
            maxLength={1000}
            onBlur={saveLink}
          />
        </div>
        {badLink && (
          <p className="ui-error" role="alert">
            Link not saved. Use a page of the shop (starting with /) or an address starting with https://.
          </p>
        )}
        {button.trim() && !link.trim() && <span className="ad-muted ad-sm">The button shows once the ad has a link.</span>}
        <div className="ad-ads__dates">
          <label>
            <span>Show from</span>
            <input
              type="date"
              className="sh-input"
              value={dayOf(s.starts_at)}
              onChange={(e) => saveDates(dayStart(e.target.value), s.ends_at ?? null)}
            />
          </label>
          <label>
            <span>Last day</span>
            <input
              type="date"
              className="sh-input"
              value={dayOf(s.ends_at)}
              onChange={(e) => saveDates(s.starts_at ?? null, dayEnd(e.target.value))}
            />
          </label>
          <span className="ad-muted ad-sm">Leave empty to show always. With dates, the ad switches on and off by itself.</span>
        </div>
        {/* a shop older than event ads does not send the field, and would not keep it */}
        {s.event_id !== undefined && <AdEventField eventId={s.event_id} events={events} onSave={onSave} />}
        <div className="ad-ads__behind">
          <b>Pictures behind the ad</b>
          <div className="ad-seg" role="group" aria-label="Pictures behind the ad">
            {BACKDROPS.map((b) => (
              <button
                key={b.value}
                type="button"
                className={backdrop === b.value ? "is-active" : ""}
                aria-pressed={backdrop === b.value}
                onClick={() => backdrop !== b.value && onSave({ backdrop: b.value })}
              >
                {b.label}
              </button>
            ))}
          </div>
          <span className="ad-muted ad-sm">{BACKDROPS.find((b) => b.value === backdrop)?.help}</span>
          {backdrop === "photo" && (
            <div className="ad-slide__photo">
              <PhotoUploader
                single
                folder="slides"
                urls={s.image_url ? [s.image_url] : []}
                onChange={(urls) => onSave({ image_url: urls[0] ?? null, photo_focus: null })}
              />
              {s.image_url ? (
                <button
                  type="button"
                  className="ad-ads__face"
                  aria-pressed={framing === s.image_url}
                  title="Mark the point the banner keeps in view, for example a character's face"
                  onClick={() => setFraming(framing === s.image_url ? null : s.image_url)}
                >
                  ◎ Keep in view
                </button>
              ) : (
                <span className="ad-muted ad-sm">No photo yet: product photos show until you add one.</span>
              )}
            </div>
          )}
          {backdrop === "photo" && s.image_url && framing === s.image_url && (
            <BannerPhotoFocus url={s.image_url} saved={s.photo_focus} onSave={onSave} onClose={() => setFraming(null)} />
          )}
          {backdrop === "chosen" && (
            <div className="ad-ads__pick">
              {picked.length > 0 && (
                <ul className="ad-ads__picked">
                  {picked.map((id, i) => {
                    const p = byId.get(id);
                    return (
                      <li key={id} className={i >= BACKDROP_PHOTOS ? "is-extra" : ""}>
                        {p?.images[0] ? <img src={resized(p.images[0], 96)} alt="" /> : <i aria-hidden />}
                        <span title={p?.name}>{p ? p.name : "No longer in the shop"}</span>
                        {p?.images[0] && (
                          <button
                            type="button"
                            className="ad-ads__face"
                            aria-pressed={facing === id}
                            title="Mark the character's face, so the picture behind the ad is framed on it"
                            onClick={() => setFacing(facing === id ? null : id)}
                          >
                            ◎ Face
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Take ${p?.name ?? "this product"} off the ad`}
                          onClick={() => onSave({ product_ids: picked.filter((x) => x !== id) })}
                        >
                          ×
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {facing && byId.get(facing)?.images[0] && (
                <PhotoFocusEditor
                  key={facing}
                  productId={facing}
                  url={byId.get(facing)!.images[0]}
                  onSaved={(focus) => onFaces(facing, focus)}
                  onClose={() => setFacing(null)}
                />
              )}
              {picked.length > 0 && (
                <span className="ad-muted ad-sm">
                  Each picture is framed on the character's face. The shop guesses where it is; press ◎ Face to mark it yourself.
                </span>
              )}
              {picked.length === 0 && (
                <span className="ad-muted ad-sm">Nothing picked yet: recent product photos show until you pick.</span>
              )}
              {picked.length > BACKDROP_PHOTOS && (
                <span className="ad-muted ad-sm">The first {BACKDROP_PHOTOS} that shoppers can see are shown; the rest stand by.</span>
              )}
              {picked.length < MAX_PICKED && (
                <>
                  <input
                    className="sh-input ad-slide__sub"
                    value={find}
                    onChange={(e) => setFind(e.target.value)}
                    aria-label="Find a product to show behind the ad"
                    placeholder="Find a product by name, series or character"
                  />
                  {found.length > 0 && (
                    <ul className="ad-ads__found">
                      {found.map((p) => (
                        <li key={p.id}>
                          <button type="button" onClick={() => onSave({ product_ids: [...picked, p.id] })}>
                            {p.images[0] ? <img src={resized(p.images[0], 96)} alt="" /> : <i aria-hidden />}
                            <span>{p.name}</span>
                            {!p.images.length && <em>no photo</em>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {words.length >= 2 && found.length === 0 && <span className="ad-muted ad-sm">No product matches.</span>}
                </>
              )}
            </div>
          )}
        </div>
        <button type="button" className="ad-remove" onClick={onRemove}>
          Remove
        </button>
      </div>
      <button
        type="button"
        className={`sh-toggle ${s.is_visible ? "is-on" : ""}`}
        style={{ marginTop: 6 }}
        aria-pressed={s.is_visible}
        aria-label="Visible on storefront"
        onClick={() => onSave({ is_visible: !s.is_visible })}
      />
    </div>
  );
}

/** Whether the shop has the event: one just added has a made-up id until its name is saved. */
const isSavedEvent = (e: StoreEvent) => !e.id.startsWith("default-") && !e.id.startsWith("new-");

export function EventsCard({ ctx }: { ctx: Ctx }) {
  const events = ctx.data.events;
  const setEvents = (next: StoreEvent[]) => ctx.setData((d) => ({ ...d, events: next }));

  const save = async (e: StoreEvent, patch: Partial<StoreEvent>) => {
    const next = { ...e, ...patch };
    if (next.start_date && next.end_date && next.end_date < next.start_date) {
      ctx.flash("End date must be after the start date");
      return;
    }
    setEvents(events.map((x) => (x.id === e.id ? next : x)));
    const body = JSON.stringify({
      name: next.name,
      city: next.city,
      startDate: next.start_date,
      endDate: next.end_date,
      boothInfo: next.booth_info,
      isVisible: next.is_visible,
      sortOrder: next.sort_order,
      // only when it was just ticked or unticked: left out, the shop keeps its mark, so two saves close together can't undo it
      isConfirmed: patch.is_confirmed,
      venue: patch.venue,
      link: patch.link,
    });
    try {
      if (!isSavedEvent(e)) {
        const res = await api<{ event: StoreEvent }>("/admin/events", { method: "POST", body });
        setEvents(events.map((x) => (x.id === e.id ? res.event : x)));
      } else {
        await api(`/admin/events/${e.id}`, { method: "PUT", body });
      }
      ctx.flash("Event saved");
    } catch (err) {
      ctx.flash(errMsg(err));
      // same for the mark (the ads tied to the event read it), and a refused venue or link: as it was, so leaving the field tries again
      const { is_confirmed, venue, link } = e;
      const was = {
        ...(patch.is_confirmed !== undefined && { is_confirmed }),
        ...(patch.venue !== undefined && { venue }),
        ...(patch.link !== undefined && { link }),
      };
      if (Object.keys(was).length) ctx.setData((d) => ({ ...d, events: d.events.map((x) => (x.id === e.id ? { ...x, ...was } : x)) }));
    }
  };

  const remove = async (e: StoreEvent) => {
    setEvents(events.filter((x) => x.id !== e.id));
    if (!isSavedEvent(e)) return;
    try {
      await api(`/admin/events/${e.id}`, { method: "DELETE" });
      ctx.flash("Event removed");
    } catch (err) {
      ctx.flash(errMsg(err));
      ctx.reload();
    }
  };

  const add = () =>
    setEvents([
      ...events,
      {
        id: `new-${Date.now()}`,
        name: "",
        city: null,
        start_date: null,
        end_date: null,
        booth_info: null,
        is_visible: true,
        sort_order: events.length,
      },
    ]);

  return (
    <Card
      title="Events"
      action={
        <button type="button" className="ad-link" onClick={add}>
          + Add event
        </button>
      }
    >
      {events.length === 0 && <Empty>No events yet.</Empty>}
      {events.map((e) => (
        <EventRow key={e.id} e={e} onSave={(patch) => save(e, patch)} onRemove={() => remove(e)} />
      ))}
      <div className="ad-muted ad-sm" style={{ padding: "10px 18px" }}>
        {isOn("eventsFromAdmin") ? (
          <>
            Tick “Confirmed” once an event is certain. With a start date, it then shows on the Events page, the home page, About and the
            page for organizers, and a banner ad tied to it can show until its last day is over. Cancelled? Untick it, and it is gone from
            all of them. Write the city with its province (“Calgary, AB”).
          </>
        ) : (
          <>
            Tick “Confirmed” once an event is certain: a banner ad tied to it can then show, until the event's last day is over. The events
            shoppers read about (the Events page and “Meet us at the con”) are a separate list in the website's code, which this one does
            not change.
          </>
        )}
      </div>
    </Card>
  );
}

function EventRow({ e, onSave, onRemove }: { e: StoreEvent; onSave: (patch: Partial<StoreEvent>) => void; onRemove: () => void }) {
  const [name, setName] = useState(e.name);
  const [city, setCity] = useState(e.city ?? "");
  const [venue, setVenue] = useState(e.venue ?? "");
  const [link, setLink] = useState(e.link ?? "");
  const named = name.trim();
  return (
    <div className="ad-event">
      <label className="ad-event__field">
        <span>Event name</span>
        <input
          className="sh-input"
          value={name}
          maxLength={160}
          onChange={(x) => setName(x.target.value)}
          onBlur={() => named && name !== e.name && onSave({ name: named })}
        />
      </label>
      <label className="ad-event__field">
        <span>City</span>
        <input
          className="sh-input"
          value={city}
          maxLength={120}
          placeholder="Calgary, AB"
          onChange={(x) => setCity(x.target.value)}
          onBlur={() => named && city !== (e.city ?? "") && onSave({ name: named, city: city.trim() || null })}
        />
      </label>
      <label className="ad-event__field">
        <span>Start date</span>
        <input
          className="sh-input"
          type="date"
          value={e.start_date ?? ""}
          onChange={(x) => named && onSave({ name: named, start_date: x.target.value || null })}
        />
      </label>
      <label className="ad-event__field">
        <span>End date</span>
        <input
          className="sh-input"
          type="date"
          value={e.end_date ?? ""}
          onChange={(x) => named && onSave({ name: named, end_date: x.target.value || null })}
        />
      </label>
      <button type="button" className="ad-x" onClick={onRemove} aria-label={`Remove ${e.name}`}>
        ×
      </button>
      {/* like the mark below: only for a saved event, and a shop that keeps them */}
      {e.venue !== undefined && (
        <label className="ad-event__field">
          <span>Venue (optional)</span>
          <input
            className="sh-input"
            value={venue}
            maxLength={160}
            placeholder="Genesis Centre"
            onChange={(x) => setVenue(x.target.value)}
            onBlur={() => named && venue.trim() !== (e.venue ?? "") && onSave({ name: named, venue: venue.trim() || null })}
          />
        </label>
      )}
      {e.link !== undefined && (
        <label className="ad-event__field ad-event__field--wide">
          <span>The event's website (optional)</span>
          <input
            className="sh-input"
            type="url"
            inputMode="url"
            value={link}
            maxLength={1000}
            placeholder="https://"
            onChange={(x) => setLink(x.target.value)}
            onBlur={() => named && link.trim() !== (e.link ?? "") && onSave({ name: named, link: link.trim() || null })}
          />
        </label>
      )}
      {e.is_confirmed !== undefined && (
        <CheckboxField
          label="Confirmed"
          aria-label={`Confirmed: ${e.name}`}
          checked={e.is_confirmed}
          onChange={(x) => named && onSave({ name: named, is_confirmed: x.target.checked })}
        />
      )}
      {isOn("eventsFromAdmin") && e.is_confirmed && !e.start_date && (
        <div className="ad-muted ad-sm ad-event__hint">Give it a start date: shoppers don't see it without one.</div>
      )}
    </div>
  );
}

// ================================================================ Settings
export function SettingsScreen({ ctx }: { ctx: Ctx }) {
  const s = ctx.data.settings;
  const r = ctx.data.readiness;
  const [form, setForm] = useState(() => toForm(s));
  const [saving, setSaving] = useState(false);
  useEffect(() => setForm(toForm(s)), [s]);
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(s));

  const put = async (patch: Partial<StoreSettings>) => {
    const res = await api<{ settings: StoreSettings }>("/admin/settings", { method: "PUT", body: JSON.stringify(patch) });
    ctx.setData((d) => ({ ...d, settings: res.settings }));
  };

  const toggleMaintenance = async () => {
    if (!ctx.isOwner) {
      ctx.flash("Only the owner can change this");
      return;
    }
    try {
      await put({ maintenance_mode: !s.maintenance_mode });
      ctx.flash(s.maintenance_mode ? "Site is back online" : "Site is now showing the maintenance page");
    } catch (e) {
      ctx.flash(errMsg(e));
    }
  };

  const pickProvider = async (id: "paypal" | "square", name: string) => {
    if (!ctx.isOwner) {
      ctx.flash("Only the owner can change payments");
      return;
    }
    if (id === s.payment_provider) return;
    try {
      await put({ payment_provider: id });
      ctx.flash(`Checkout now uses ${name}`);
    } catch (e) {
      ctx.flash(errMsg(e));
    }
  };

  const save = async () => {
    const cents = (v: string) => Math.round(Number(v) * 100);
    const numeric = {
      shipping_standard_cents: cents(form.standard),
      shipping_express_cents: cents(form.express),
      free_shipping_threshold_cents: cents(form.free),
      low_stock_threshold: Number(form.low),
      fx_cad_usd: Number(form.fx),
      handling_days_min: Number(form.hMin),
      handling_days_max: Number(form.hMax),
    };
    if (Object.values(numeric).some((v) => !Number.isFinite(v) || v < 0)) {
      ctx.flash("Check the numbers. Values must be zero or more");
      return;
    }
    if (numeric.handling_days_max < numeric.handling_days_min) {
      ctx.flash("Handling max must be at least the min");
      return;
    }
    const parcel = {
      parcel_weight_g: Number(form.pWeight),
      parcel_length_cm: Number(form.pLength),
      parcel_width_cm: Number(form.pWidth),
      parcel_height_cm: Number(form.pHeight),
    };
    if (Object.values(parcel).some((v) => !Number.isInteger(v) || v < 1) || !(Number(form.pack) >= 0)) {
      ctx.flash("The parcel size needs whole numbers above 0");
      return;
    }
    const patch: Partial<StoreSettings> = {
      ...numeric,
      ...parcel,
      packaging_weight_g: Math.round(Number(form.pack)),
      ship_from_postal: form.fromPostal.trim() || null,
      ship_from_city: form.fromCity.trim() || null,
      ship_from_province: form.fromProvince.trim() || null,
      maintenance_message: form.maintenanceMessage.trim() || null,
      // the API takes the playlist's address or id and keeps the id (blank turns the button off)
      music_playlist_id: form.playlist.trim() || null,
    };
    setSaving(true);
    try {
      await put(patch);
      ctx.flash("Settings saved");
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  // [label, passes, needed before Square can take payments]. The webhook only keeps stock fresh, so it is recommended, not required.
  const checks: [string, boolean | undefined, boolean][] = [
    ["Square app & location connected", r?.appAndLocationConnected, true],
    ["Catalog + inventory syncing", r?.catalogAndInventorySyncing, true],
    ["Live mode (real cards are charged)", r?.liveMode, false],
    ["3-D Secure (verifyBuyer) enabled", r?.threeDSecureEnabled, false],
    ["Webhook signature key set (keeps stock up to date)", r?.webhookKeySet, false],
  ];
  const squareReady = checks.every(([, ok, needed]) => ok || !needed);
  const field = (k: keyof typeof form) => ({
    value: form[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value })),
    disabled: !ctx.isOwner,
  });

  return (
    <>
      {!ctx.isOwner && <div className="ad-banner">Settings are read-only for staff accounts.</div>}
      <EbaySettings ctx={ctx} />
      <section className="ad-card ad-pad" style={{ marginBottom: 16, borderColor: s.maintenance_mode ? "var(--red)" : undefined }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div className="ad-h3">Maintenance mode</div>
            <div className="ad-muted" style={{ fontSize: 13 }}>
              {s.maintenance_mode
                ? "The storefront and checkout are showing the maintenance page to everyone right now. Admin stays reachable."
                : "Takes the storefront and checkout offline for shoppers and shows a maintenance page instead. Admin stays reachable either way."}
            </div>
          </div>
          <button
            type="button"
            className="sh-btn"
            style={s.maintenance_mode ? { background: "var(--red)" } : undefined}
            disabled={!ctx.isOwner}
            onClick={toggleMaintenance}
          >
            {s.maintenance_mode ? "Turn maintenance mode off" : "Turn maintenance mode on"}
          </button>
        </div>
        <label style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 12, fontSize: 14 }}>
          <span>Message shown to shoppers (optional)</span>
          <textarea
            className="sh-input"
            style={{ width: "100%", resize: "vertical" }}
            rows={2}
            placeholder="Spin Hobby is currently down for maintenance. We'll be back shortly."
            value={form.maintenanceMessage}
            onChange={(e) => setForm((f) => ({ ...f, maintenanceMessage: e.target.value }))}
            disabled={!ctx.isOwner}
          />
        </label>
      </section>
      <div className="ad-two">
        <section className="ad-card ad-pad">
          <div>
            <div className="ad-h3">Payment provider</div>
            <div className="ad-muted" style={{ fontSize: 13 }}>
              Checkout switches instantly. Both use the same order flow.
            </div>
          </div>
          <div className="ad-providers">
            {(
              [
                ["paypal", "PayPal", "Live"],
                ["square", "Square Payments", squareReady ? "Ready to enable" : "Not ready yet"],
              ] as const
            ).map(([id, name, idle]) => {
              const active = s.payment_provider === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`ad-provider ${active ? "is-active" : ""}`}
                  onClick={() => pickProvider(id, name)}
                  aria-pressed={active}
                  disabled={!ctx.isOwner}
                >
                  <span className="ad-provider__name">{name}</span>
                  <span className="ad-provider__state" style={{ color: active ? "var(--teal)" : "var(--muted)" }}>
                    {active ? "Active at checkout" : idle}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="ad-checks">
            <div className="ad-strong" style={{ fontWeight: 800, fontSize: 13.5 }}>
              Square Payments readiness
            </div>
            {checks.map(([label, ok]) => (
              <div key={label} className="ad-check">
                <span style={{ background: ok ? "var(--teal)" : "var(--gold)" }}>{ok ? "✓" : "!"}</span>
                {label}
              </div>
            ))}
            {!squareReady && (
              <div className="ad-muted ad-sm" style={{ marginTop: 4 }}>
                Keep PayPal active until the first two checks pass.
              </div>
            )}
            {squareReady && !r?.webhookKeySet && (
              <div className="ad-muted ad-sm" style={{ marginTop: 4 }}>
                Recommended: add Square's webhook so stock sold in the store shows up here right away.
              </div>
            )}
          </div>
        </section>
        <div className="ad-stack">
          <section className="ad-card ad-pad">
            <div className="ad-h3">Shipping (CAD)</div>
            <label className="ad-kv">
              <span>Standard ({transitRange("standard")} days)</span>
              <input className="sh-input" inputMode="decimal" {...field("standard")} />
            </label>
            <label className="ad-kv">
              <span>Express ({transitRange("express")} days)</span>
              <input className="sh-input" inputMode="decimal" {...field("express")} />
            </label>
            <label className="ad-kv">
              <span>Free standard shipping over</span>
              <input className="sh-input" inputMode="decimal" {...field("free")} />
            </label>
            <p className="ad-muted ad-sm" style={{ margin: 0 }}>
              With live courier rates (below), these flat prices are only used when a courier can't be reached. Over the free-shipping
              amount the cheapest courier is free and faster ones cost only the difference.
            </p>
          </section>
          <section className="ad-card ad-pad">
            <div className="ad-h3">Live courier rates</div>
            <p className="ad-muted ad-sm" style={{ margin: 0 }}>
              {s.easypost_configured
                ? s.ship_from_postal
                  ? "On: shoppers choose between Canada Post, UPS, Purolator and the other couriers on your EasyPost account, priced to their postal code."
                  : "The EasyPost key is set. Add the ship-from postal code to turn live rates on."
                : "Off: the server has no EasyPost key (EASYPOST_API_KEY), so checkout uses the flat prices above."}
            </p>
            <label className="ad-kv">
              <span>Ship from: postal code</span>
              <input className="sh-input" placeholder="T2P 1J9" {...field("fromPostal")} />
            </label>
            <label className="ad-kv">
              <span>City</span>
              <input className="sh-input" placeholder="Calgary" {...field("fromCity")} />
            </label>
            <label className="ad-kv">
              <span>Province</span>
              <input className="sh-input" placeholder="AB" {...field("fromProvince")} />
            </label>
            <div className="ad-kv">
              <span>Default item: weight (g)</span>
              <input className="sh-input" inputMode="numeric" {...field("pWeight")} />
            </div>
            <div className="ad-kv">
              <span>Default item: box (cm)</span>
              <span className="ad-range">
                <input className="sh-input" inputMode="numeric" aria-label="Length in cm" {...field("pLength")} />×
                <input className="sh-input" inputMode="numeric" aria-label="Width in cm" {...field("pWidth")} />×
                <input className="sh-input" inputMode="numeric" aria-label="Height in cm" {...field("pHeight")} />
              </span>
            </div>
            <label className="ad-kv">
              <span>Packaging per order (g)</span>
              <input className="sh-input" inputMode="numeric" {...field("pack")} />
            </label>
            <p className="ad-muted ad-sm" style={{ margin: 0 }}>
              A courier prices by weight and box size. Each product uses its own size if set, else its category's (Admin &gt; Categories),
              else this default. Several items are stacked in one box.
            </p>
            <PackedSizeCounts />
          </section>
          <section className="ad-card ad-pad">
            <div className="ad-h3">Storefront</div>
            <label className="ad-kv">
              <span>Low-stock threshold</span>
              <input className="sh-input" inputMode="numeric" {...field("low")} />
            </label>
            <div className="ad-kv">
              <span>CAD → USD rate</span>
              <span>
                {ctx.data.liveFx ? (
                  <>
                    <b>{ctx.data.liveFx.cadUsd}</b> from the Bank of Canada ({dayLabel(ctx.data.liveFx.date)}), updated by itself
                  </>
                ) : (
                  <span className="ad-muted">Bank of Canada can't be reached right now, so the backup rate below is used</span>
                )}
              </span>
            </div>
            <label className="ad-kv">
              <span>Backup rate (if the bank can't be reached)</span>
              <input className="sh-input" inputMode="decimal" {...field("fx")} />
            </label>
            <div className="ad-kv">
              <span>Handling time (days)</span>
              <span className="ad-range">
                <input className="sh-input" inputMode="numeric" aria-label="Minimum days" {...field("hMin")} />–
                <input className="sh-input" inputMode="numeric" aria-label="Maximum days" {...field("hMax")} />
              </span>
            </div>
            <label className="ad-kv">
              <span>Shop playlist (YouTube)</span>
              <input className="sh-input" placeholder="https://www.youtube.com/playlist?list=…" {...field("playlist")} />
            </label>
            <p className="ad-muted ad-sm" style={{ margin: 0 }}>
              Paste a YouTube playlist's address to show a "Shop playlist" button on the storefront. Nothing plays until a shopper presses
              it, and the player stays visible, as YouTube requires. Use playlists of official uploads. Leave blank to hide the button.
            </p>
          </section>
          <PhotoSizeCard ctx={ctx} />
          <SettingsPreview form={form} liveFx={ctx.data.liveFx?.cadUsd ?? null} />
          {ctx.isOwner && (
            <div className="ad-save-bar">
              {dirty && <span className="ad-muted ad-sm">Unsaved changes</span>}
              <button type="button" className="sh-btn sh-btn--ghost" disabled={!dirty || saving} onClick={() => setForm(toForm(s))}>
                Reset
              </button>
              <button type="button" className="sh-btn" disabled={!dirty || saving} onClick={save}>
                {saving ? "Saving…" : "Save settings"}
              </button>
            </div>
          )}
        </div>
      </div>
      {ctx.isOwner && <PolicyReports />}
    </>
  );
}

function SettingsPreview({ form, liveFx }: { form: ReturnType<typeof toForm>; liveFx: number | null }) {
  const free = Number(form.free);
  const fx = liveFx ?? Number(form.fx);
  const days = form.hMin === form.hMax ? form.hMin : `${form.hMin}–${form.hMax}`;
  const low = Number(form.low);
  return (
    <StorefrontPreview label="How shoppers see these settings">
      <div className="ad-preview__bar">
        <span style={{ color: "var(--gold)" }}>●</span> Free shipping on orders over $
        {Number.isFinite(free) ? (Number.isInteger(free) ? free : free.toFixed(2)) : "—"} CAD · Canada &amp; US
      </div>
      <div className="ad-preview__lines">
        <span style={{ color: "var(--teal)" }}>In stock · ships in {days} days</span>
        <span style={{ color: "var(--teal)" }}>
          1 in stock · ships in {days} days{" "}
          <span className="ad-muted">
            (low stock, {Number.isFinite(low) ? low : "—"} or fewer, is marked in the admin only: most items are one of a kind, so shoppers
            just see how many are in stock)
          </span>
        </span>
        <span>
          $100.00 CAD shows as <b>≈ ${Number.isFinite(fx) ? (100 * fx).toFixed(2) : "—"} USD</b> when a shopper picks USD (charged in CAD)
        </span>
      </div>
    </StorefrontPreview>
  );
}

function toForm(s: StoreSettings) {
  return {
    standard: (s.shipping_standard_cents / 100).toFixed(2),
    express: (s.shipping_express_cents / 100).toFixed(2),
    free: (s.free_shipping_threshold_cents / 100).toFixed(2),
    low: String(s.low_stock_threshold),
    fx: String(Number(s.fx_cad_usd)),
    hMin: String(s.handling_days_min),
    hMax: String(s.handling_days_max),
    maintenanceMessage: s.maintenance_message ?? "",
    playlist: s.music_playlist_id ?? "",
    fromPostal: s.ship_from_postal ?? "",
    fromCity: s.ship_from_city ?? "",
    fromProvince: s.ship_from_province ?? "",
    pWeight: String(s.parcel_weight_g ?? 500),
    pLength: String(s.parcel_length_cm ?? 30),
    pWidth: String(s.parcel_width_cm ?? 20),
    pHeight: String(s.parcel_height_cm ?? 15),
    pack: String(s.packaging_weight_g ?? 150),
  };
}
