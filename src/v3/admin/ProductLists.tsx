import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useMemo, useRef, useState } from "react";
import { api, apiFile } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { Banner, Button, Card, ConfirmDialog, DataTable, Dialog, EmptyState, SearchInput, Toolbar, type Column } from "../../components";
import { buildTree, indentLabel } from "../categoryTree";
import { dateLabel, money } from "../format";
import { photo } from "../photo";
import { checkUpc } from "./barcode";
import { useDebounced } from "./catalog";
import { ZeroHideButton, type ZeroHideResult } from "./ZeroHideButton";
import type { Ctx } from "./Screens";

// the camera scanner (and its barcode reader) only loads when a 📷 button is pressed
const BarcodeScanner = lazy(() => import("./BarcodeScanner"));

/** One sellable variation, as the product-lists API gives it (most products have just one). */
interface ProductListRow {
  variationId: string;
  itemId: string;
  name: string;
  variationName: string | null;
  variationCount: number;
  series: string | null;
  category: string | null;
  priceCents: number;
  /** null: stock isn't tracked (counts as in stock, shown blank). */
  stock: number | null;
  sku: string | null;
  upc: string | null;
  imageUrl: string | null;
  source: "square" | "manual";
  /** Shown on the website. */
  visible: boolean;
}
interface ItemsResponse {
  items: ProductListRow[];
  truncated: boolean;
}
interface SavedListSummary {
  id: string;
  name: string;
  partner: string;
  sharePercent: number;
  itemCount: number;
  updatedAt: string;
}
interface SavedList {
  id: string;
  name: string;
  partner: string;
  sharePercent: number;
  variationIds: string[];
  updatedAt: string;
}
interface SavedListDetail {
  list: SavedList;
  rows: ProductListRow[];
  missing: string[];
}
interface SkuPreview {
  assignments: { variationId: string; itemId: string; name: string; sku: string }[];
  skipped: { variationId: string; name: string; reason: string; sku: string | null }[];
}
interface SkuResult {
  saved: { variationId: string; sku: string }[];
  failed: { variationId: string; name: string; error: string }[];
}

const BASE = "/admin/product-lists";
const skuPreview = (variationIds: string[]) =>
  api<SkuPreview>(`${BASE}/skus/preview`, { method: "POST", body: JSON.stringify({ variationIds }) });
const KEY = ["product-lists"] as const;
const DEFAULT_SHARE = "65";

/** The spreadsheet's columns, in the sheet's order (keys as the server takes them). */
const SHEET_COLUMNS = [
  { key: "photo", label: "Photo" },
  { key: "itemId", label: "Item ID (SKU)" },
  { key: "upc", label: "UPC / JAN" },
  { key: "name", label: "Product name" },
  { key: "series", label: "Series" },
  { key: "category", label: "Category" },
  { key: "quantity", label: "Quantity" },
  { key: "srp", label: "SRP (price)" },
  { key: "cost", label: "Consignment cost" },
] as const;
type SheetColumn = (typeof SHEET_COLUMNS)[number]["key"];
const ALL_COLUMNS: SheetColumn[] = SHEET_COLUMNS.map((c) => c.key);
/** This browser remembers the last columns picked, so a partner's usual sheet needs no new ticks. */
const COLUMNS_STORAGE = "spinhobby.productLists.columns";
function loadColumns(): SheetColumn[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COLUMNS_STORAGE) ?? "null");
    if (Array.isArray(saved)) {
      const picked = ALL_COLUMNS.filter((k) => saved.includes(k));
      if (picked.length) return picked;
    }
  } catch {
    // no storage, or something unreadable in it: all columns
  }
  return ALL_COLUMNS;
}
/** The most products the server takes in one export, SKU preview or saved list. */
const MAX_SELECTION = 1000;
const OVER_LIMIT_HINT = `At most ${MAX_SELECTION} products: untick some.`;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const statusOf = (e: unknown) => (e as { status?: number }).status;

const fullName = (r: ProductListRow) => (r.variationCount > 1 && r.variationName ? `${r.name} – ${r.variationName}` : r.name);
const byName = (a: ProductListRow, b: ProductListRow) =>
  a.name.localeCompare(b.name) || (a.variationName ?? "").localeCompare(b.variationName ?? "");
/** The shop's own item ids are 5 digits; anything else (an SH- code from Labels, a supplier's SKU) is kept as it is. */
const isShopSku = (sku: string) => /^\d{5}$/.test(sku);

/** The vendor share as a number when it is valid (more than 0, at most 100, two decimals at most), else null. */
function parseShare(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= 100 ? n : null;
}

/** Today in this computer's time zone, as YYYY-MM-DD. */
function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A partner's name made safe for a file name on Windows (no \ / : * ? " < > | or control characters, no trailing dot). */
function fileSafe(name: string) {
  const kept = Array.from(name)
    .filter((ch) => ch.charCodeAt(0) >= 32 && !'<>:"/\\|?*'.includes(ch))
    .join("");
  return kept
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
}

/** Only when the server's own file name can't be read: the server's matches the date and partner printed in the sheet. */
const catalogueFileName = (partner: string) => `Spin Hobby - ${fileSafe(partner) || "Partner"} Product Catalogue - ${localDay()}.xlsx`;

/** The file name from a Content-Disposition header: the UTF-8 filename* first, then the plain filename="…". */
function dispositionFileName(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try {
      const name = decodeURIComponent(star[1].trim().replace(/^"|"$/g, ""));
      if (name) return name;
    } catch {
      /* badly encoded: try the plain name */
    }
  }
  const plain = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(header) ?? /filename\s*=\s*([^;]+)/i.exec(header);
  const name = plain?.[1].replace(/\\(.)/g, "$1").trim();
  return name || null;
}
/** The most characters a saved list's name can have (the server's limit too). */
const MAX_LIST_NAME = 80;
/** "Partner – Dec 2026", with a long partner name cut so the whole name still fits. */
function suggestedListName(partner: string) {
  const month = ` – ${new Date().toLocaleString("en-CA", { month: "short" }).replace(".", "")} ${new Date().getFullYear()}`;
  return `${(partner.trim() || "Partner").slice(0, MAX_LIST_NAME - month.length).trim()}${month}`;
}

/** Ids in a saved list's order (`order`), with any not in it after, in the order given. */
function inListOrder(ids: string[], order: string[] | undefined) {
  const rank = new Map((order ?? []).map((id, i) => [id, i]));
  return ids
    .map((id, i) => ({ id, at: rank.get(id) ?? rank.size + i }))
    .sort((a, b) => a.at - b.at)
    .map(({ id }) => id);
}

/**
 * Admin > Product lists: picks products to send to a consignment partner (a shop that sells them for us), gives them the shop's
 * 5-digit item ids and their UPC / JAN, and downloads the catalogue as an Excel sheet with photos, prices and the partner's cost.
 * A selection can be saved under a name and opened again later, with today's prices and stock.
 */
export function ProductListsScreen({ ctx }: { ctx: Ctx }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [categoryId, setCategoryId] = useState("");
  const [inStock, setInStock] = useState(true);
  const [upcFilter, setUpcFilter] = useState<"" | "has" | "missing">("");
  const [partner, setPartner] = useState("");
  const [share, setShare] = useState(DEFAULT_SHARE);
  const [sheetColumns, setSheetColumns] = useState<SheetColumn[]>(loadColumns);
  const toggleColumn = (key: SheetColumn, on: boolean) => {
    const next = ALL_COLUMNS.filter((k) => (k === key ? on : sheetColumns.includes(k)));
    setSheetColumns(next);
    try {
      localStorage.setItem(COLUMNS_STORAGE, JSON.stringify(next));
    } catch {
      // private browsing: just not remembered
    }
  };
  const withCost = sheetColumns.includes("cost");
  const shareValue = parseShare(share);
  // the ticked rows by variation id; kept while the filters change, so a list can be built from several searches
  const [selected, setSelected] = useState<Map<string, ProductListRow>>(new Map());
  // the saved list that is open, and whether the table shows only its rows
  const [openId, setOpenId] = useState<string | null>(null);
  const [onlyList, setOnlyList] = useState(false);
  const [listName, setListName] = useState("");
  // "Generate SKUs": the server's proposal, shown for a check before anything is saved
  const [skuProposal, setSkuProposal] = useState<{ ids: string[]; preview: SkuPreview } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [exporting, setExporting] = useState(false);
  // the last download left out items that are no longer for sale
  const [skippedNote, setSkippedNote] = useState<string | null>(null);

  const tree = useMemo(() => buildTree(ctx.data.categories), [ctx.data.categories]);
  const items = useQuery({
    queryKey: [...KEY, "items", q, categoryId, inStock, upcFilter],
    queryFn: () => {
      const p = new URLSearchParams({ inStock: String(inStock) });
      if (upcFilter) p.set("upc", upcFilter);
      if (q) p.set("q", q);
      if (categoryId) p.set("categoryId", categoryId);
      return api<ItemsResponse>(`${BASE}/items?${p}`);
    },
    placeholderData: keepPreviousData,
  });
  const saved = useQuery({ queryKey: [...KEY, "saved"], queryFn: () => api<{ lists: SavedListSummary[] }>(`${BASE}/saved`) });
  const detail = useQuery({
    queryKey: [...KEY, "saved", openId],
    queryFn: () => api<SavedListDetail>(`${BASE}/saved/${encodeURIComponent(openId!)}`),
    enabled: !!openId,
  });

  const showingList = onlyList && !!openId;
  const rows = useMemo(() => (showingList ? (detail.data?.rows ?? []) : (items.data?.items ?? [])), [showingList, detail.data, items.data]);
  // the newest copy of every row on screen, so the selection shows today's stock, SKU and UPC after a change
  const latest = useMemo(() => {
    const m = new Map<string, ProductListRow>();
    for (const r of [...(detail.data?.rows ?? []), ...(items.data?.items ?? [])]) m.set(r.variationId, r);
    return m;
  }, [detail.data, items.data]);
  // A saved list that is open keeps its own order (for the sheet and Update), with new ticks after it in the order they were ticked;
  // otherwise the selection goes by name.
  const listOrder = openId ? detail.data?.list.variationIds : undefined;
  const selectedRows = useMemo(() => {
    const current = [...selected.values()].map((r) => latest.get(r.variationId) ?? r);
    if (!openId) return current.sort(byName);
    const byId = new Map(current.map((r) => [r.variationId, r]));
    return inListOrder([...byId.keys()], listOrder).map((id) => byId.get(id)!);
  }, [selected, latest, openId, listOrder]);
  const selectedIds = useMemo(() => selectedRows.map((r) => r.variationId), [selectedRows]);
  // The open list's items that can't be listed today (deactivated, not sellable, deleted): they can't be ticked, but Update keeps
  // them at their saved places, so an item that is only off sale for a while comes back on the list.
  const missingIds = useMemo(() => (openId ? (detail.data?.missing ?? []) : []), [openId, detail.data]);
  const updateIds = useMemo(
    () => (missingIds.length ? inListOrder([...new Set([...selectedIds, ...missingIds])], listOrder) : selectedIds),
    [selectedIds, missingIds, listOrder],
  );
  const overLimit = selectedRows.length > MAX_SELECTION;
  // the share matters only when the sheet has the cost column
  const canExport =
    selectedRows.length > 0 && !overLimit && !!partner.trim() && sheetColumns.length > 0 && (!withCost || shareValue != null);
  const totalQty = selectedRows.reduce((sum, r) => sum + (r.stock ?? 0), 0);
  const untracked = selectedRows.filter((r) => r.stock == null).length;

  const selection = useMemo(() => new Set<string | number>(selected.keys()), [selected]);
  // the header tick and row ticks act on the rows shown only: ticks on rows hidden by the filters stay as they are
  const onSelectionChange = (next: Set<string | number>) => {
    setSelected((prev) => {
      const m = new Map(prev);
      for (const r of rows) {
        if (next.has(r.variationId)) {
          if (!m.has(r.variationId)) m.set(r.variationId, r);
        } else m.delete(r.variationId);
      }
      return m;
    });
  };
  const selectAllShown = () => onSelectionChange(new Set([...selection, ...rows.map((r) => r.variationId)]));

  // The UPC boxes in table order, so Enter (a scanner ends each code with one) moves to the next row's box.
  const upcInputs = useRef(new Map<string, HTMLInputElement>());
  const registerUpc = useCallback((id: string, el: HTMLInputElement | null) => {
    if (el) upcInputs.current.set(id, el);
    else upcInputs.current.delete(id);
  }, []);
  const focusNextUpc = (id: string) => {
    const i = rows.findIndex((r) => r.variationId === id);
    const next = i >= 0 ? rows[i + 1] : undefined;
    const el = next && upcInputs.current.get(next.variationId);
    if (el) {
      el.focus();
      el.select();
    }
  };
  // UPC saves still on their way (Square first, then here): a download waits for them, so the sheet has the codes just entered
  const pendingUpc = useRef(new Set<Promise<unknown>>());
  const trackUpc = useCallback((p: Promise<unknown>) => {
    pendingUpc.current.add(p);
    const done = () => pendingUpc.current.delete(p);
    p.then(done, done);
  }, []);
  // a saved UPC goes straight into the lists already loaded: reloading up to 3000 rows after every scan would be slow
  const upcSaved = (variationId: string, upc: string | null) => {
    const patch = (r: ProductListRow) => (r.variationId === variationId ? { ...r, upc } : r);
    queryClient.setQueriesData<ItemsResponse>({ queryKey: [...KEY, "items"] }, (d) => d && { ...d, items: d.items.map(patch) });
    queryClient.setQueriesData<SavedListDetail>({ queryKey: [...KEY, "saved"] }, (d) =>
      d && "rows" in d ? { ...d, rows: d.rows.map(patch) } : d,
    );
  };

  /**
   * After "Zero & hide" or "Unarchive & show" (which act on the whole product, every variation): the rows on screen change in place, not
   * by reloading, so a row the "In stock only" filter would now drop stays in view with its ✓ or ✗ until the next search.
   */
  const zeroHideDone = (itemId: string) => (r: ZeroHideResult) => {
    const patch = (row: ProductListRow) =>
      row.itemId === itemId ? { ...row, visible: r.visible, ...(r.stock === 0 ? { stock: 0 } : {}) } : row;
    queryClient.setQueriesData<ItemsResponse>({ queryKey: [...KEY, "items"] }, (d) => d && { ...d, items: d.items.map(patch) });
    queryClient.setQueriesData<SavedListDetail>({ queryKey: [...KEY, "saved"] }, (d) =>
      d && "rows" in d ? { ...d, rows: d.rows.map(patch) } : d,
    );
    setSelected((prev) => {
      if (![...prev.values()].some((row) => row.itemId === itemId)) return prev;
      return new Map([...prev].map(([id, row]) => [id, patch(row)]));
    });
  };

  const openList = async (id: string) => {
    try {
      const d = await queryClient.fetchQuery({
        queryKey: [...KEY, "saved", id],
        queryFn: () => api<SavedListDetail>(`${BASE}/saved/${encodeURIComponent(id)}`),
        staleTime: 0,
      });
      setOpenId(id);
      setOnlyList(true);
      setListName(d.list.name);
      setPartner(d.list.partner);
      setShare(String(d.list.sharePercent));
      // in the list's saved order, so ticks added later come after it
      const byId = new Map(d.rows.map((r) => [r.variationId, r]));
      setSelected(new Map(d.list.variationIds.filter((id) => byId.has(id)).map((id) => [id, byId.get(id)!])));
    } catch (e) {
      ctx.flash(errMsg(e));
    }
  };
  const closeList = () => {
    setOpenId(null);
    setOnlyList(false);
  };

  const generateSkus = async () => {
    if (!selectedRows.length || overLimit) return;
    const ids = selectedRows.map((r) => r.variationId);
    setPreviewing(true);
    try {
      setSkuProposal({ ids, preview: await skuPreview(ids) });
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setPreviewing(false);
    }
  };

  const exportSheet = async () => {
    if (!canExport) return;
    setExporting(true);
    setSkippedNote(null);
    // what to send is fixed at the click; only the UPCs saved meanwhile (a box left by this click) are waited for
    const body = JSON.stringify({
      variationIds: selectedIds,
      partner: partner.trim(),
      sharePercent: shareValue ?? Number(DEFAULT_SHARE),
      columns: sheetColumns,
    });
    try {
      await Promise.allSettled([...pendingUpc.current]);
      const { blob, headers } = await apiFile(
        `${BASE}/export`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body },
        { fallbackError: "The spreadsheet could not be made.", retryOn401: true, watched: true },
      );
      const skipped = Number(headers.get("x-skipped-count") ?? 0);
      if (Number.isFinite(skipped) && skipped > 0) {
        setSkippedNote(
          `${skipped} selected item${skipped === 1 ? " is" : "s are"} no longer for sale and ${skipped === 1 ? "was" : "were"} left out.`,
        );
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = dispositionFileName(headers.get("content-disposition")) ?? catalogueFileName(partner);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000); // let the download start first
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<ProductListRow>[] = [
    {
      key: "photo",
      header: "",
      width: "48px",
      render: (r) => (
        <span className={`sh-thumb ${r.imageUrl ? "" : "sh-ph sh-ph--sm"}`} style={{ width: 40, height: 40, display: "block" }}>
          {r.imageUrl && <img {...photo(r.imageUrl, 80)} alt="" loading="lazy" />}
        </span>
      ),
    },
    {
      key: "name",
      header: "Product",
      width: "minmax(200px, 3fr)",
      render: (r) => (
        <span className="ad-acct__who">
          <b title={r.name}>{r.name}</b>
          {r.variationCount > 1 && r.variationName && <span className="ad-muted ad-sm">{r.variationName}</span>}
        </span>
      ),
    },
    { key: "series", header: "Series", width: "minmax(110px, 1.3fr)", render: (r) => <span className="ad-sm">{r.series ?? ""}</span> },
    {
      key: "category",
      header: "Category",
      width: "minmax(110px, 1.2fr)",
      render: (r) => <span className="ad-sm">{r.category ?? ""}</span>,
    },
    { key: "price", header: "Price", width: "80px", align: "right", render: (r) => money(r.priceCents) },
    {
      key: "stock",
      header: "Stock",
      width: "60px",
      align: "right",
      render: (r) =>
        r.stock == null ? (
          <span title="Stock isn't tracked">
            <span className="sh-visually-hidden">Not tracked</span>
          </span>
        ) : (
          r.stock
        ),
    },
    {
      key: "sku",
      header: "Item ID (SKU)",
      width: "120px",
      render: (r) =>
        !r.sku ? (
          <span className="ad-muted">
            <span aria-hidden="true">—</span>
            <span className="sh-visually-hidden">No SKU</span>
          </span>
        ) : isShopSku(r.sku) ? (
          <span className="ad-plist__code">{r.sku}</span>
        ) : (
          <span className="ad-plist__code" title="An older SKU (not a 5-digit item id): kept as it is">
            {r.sku} <span className="ad-plist__legacy">legacy</span>
          </span>
        ),
    },
    {
      key: "upc",
      header: "UPC / JAN",
      width: "minmax(170px, 1.4fr)",
      render: (r) => <UpcInput row={r} register={registerUpc} track={trackUpc} onSaved={upcSaved} onNext={focusNextUpc} />,
    },
    {
      key: "offSale",
      header: "Off sale",
      width: "150px",
      render: (r) => (
        <ZeroHideButton
          id={r.itemId}
          name={r.variationCount > 1 ? `${r.name} (all ${r.variationCount} variations)` : r.name}
          shown={r.visible}
          source={r.source}
          onDone={zeroHideDone(r.itemId)}
          flash={ctx.flash}
        />
      ),
    },
  ];

  const openSummary = saved.data?.lists.find((l) => l.id === openId) ?? null;

  return (
    <div className="ad-plist">
      <p className="ad-muted" style={{ margin: 0, maxWidth: "90ch" }}>
        Build a product catalogue for a consignment partner: tick the products, give them item ids and barcodes, then download the Excel
        sheet (photos, SRP and the partner's cost). Scan a barcode into a UPC box: Enter saves it and moves to the next row.
      </p>

      <Card>
        <div className="ad-plist__setup">
          <label className="ad-field">
            Partner
            <input
              className="sh-input"
              value={partner}
              maxLength={80}
              placeholder="e.g. Oomomo Calgary"
              onChange={(e) => setPartner(e.target.value)}
            />
          </label>
          <label className="ad-field ad-plist__share">
            Vendor share (% of SRP)
            <input
              className="sh-input"
              inputMode="decimal"
              value={share}
              aria-invalid={shareValue == null}
              aria-describedby="plist-share-hint"
              onChange={(e) => setShare(e.target.value.replace(/[^\d.]/g, ""))}
            />
            <span id="plist-share-hint" className={shareValue == null ? "ad-error" : "ad-muted ad-sm"}>
              {shareValue == null ? "More than 0, up to 100" : `Consignment cost = ${shareValue}% of SRP`}
            </span>
          </label>
          <div className="ad-plist__summary" aria-live="polite">
            <b>
              {selectedRows.length} selected · {totalQty} total quantity
            </b>
            {untracked > 0 && <span className="ad-muted ad-sm">{untracked} with untracked stock (counted as 0)</span>}
          </div>
        </div>
        <fieldset className="ad-plist__columns">
          <legend>Columns in the spreadsheet</legend>
          {SHEET_COLUMNS.map((c) => (
            <label key={c.key} className="ad-plist__inline-check">
              <input type="checkbox" checked={sheetColumns.includes(c.key)} onChange={(e) => toggleColumn(c.key, e.target.checked)} />{" "}
              {c.label}
            </label>
          ))}
          <button
            type="button"
            className="ad-link"
            onClick={() => {
              setSheetColumns(ALL_COLUMNS);
              try {
                localStorage.removeItem(COLUMNS_STORAGE);
              } catch {
                // nothing to forget
              }
            }}
            disabled={sheetColumns.length === ALL_COLUMNS.length}
          >
            All columns
          </button>
          {!sheetColumns.length && <span className="ad-error ad-sm">Tick at least one column to download.</span>}
        </fieldset>
        <div className="ad-plist__actions">
          <Button onClick={exportSheet} disabled={!canExport} loading={exporting}>
            {exporting ? "Making the spreadsheet…" : "Download .xlsx"}
          </Button>
          <Button variant="ghost" disabled={!selectedRows.length || overLimit || exporting} loading={previewing} onClick={generateSkus}>
            Generate SKUs for selected items without one
          </Button>
          <Button variant="ghost" disabled={!selectedRows.length} onClick={() => setSelected(new Map())}>
            Clear selection
          </Button>
          {exporting && <span className="ad-muted ad-sm">With photos this can take up to a minute.</span>}
          {overLimit && <span className="ad-error ad-sm">{OVER_LIMIT_HINT}</span>}
          {!exporting && !overLimit && selectedRows.length > 0 && !partner.trim() && (
            <span className="ad-muted ad-sm">Add the partner's name to download.</span>
          )}
        </div>
        {skippedNote && (
          <Banner tone="info" onDismiss={() => setSkippedNote(null)}>
            {skippedNote}
          </Banner>
        )}
      </Card>

      <SavedLists
        ctx={ctx}
        lists={saved.data?.lists ?? null}
        error={errorMessage(saved.error)}
        retry={() => saved.refetch()}
        openId={openId}
        listName={listName}
        setListName={setListName}
        partner={partner}
        shareValue={shareValue}
        selectedIds={selectedIds}
        updateIds={updateIds}
        keptMissing={missingIds.length}
        onOpen={openList}
        onSaved={(list) => {
          setOpenId(list.id);
          setListName(list.name);
        }}
        onDeleted={(id) => {
          if (id === openId) closeList();
        }}
      />

      {openId && (
        <Banner tone="info" action={{ label: "Close the list", onClick: closeList }}>
          Open: <b>{openSummary?.name ?? detail.data?.list.name ?? listName}</b>
          {" · "}
          <label className="ad-plist__inline-check">
            <input type="checkbox" checked={onlyList} onChange={(e) => setOnlyList(e.target.checked)} /> Show only this list
          </label>
        </Banner>
      )}
      {missingIds.length > 0 && (
        <Banner tone="error">
          {missingIds.length} saved item{missingIds.length === 1 ? " is" : "s are"} no longer for sale (deleted, retired, inactive or not
          sellable) and left out of the download: {missingIds.join(", ")}. Updating the list keeps {missingIds.length === 1 ? "it" : "them"}{" "}
          in it, so {missingIds.length === 1 ? "it comes" : "they come"} back once for sale again; to drop{" "}
          {missingIds.length === 1 ? "it" : "them"}, save as a new list.
        </Banner>
      )}

      <Toolbar>
        <SearchInput value={search} onChange={setSearch} label="Search products" placeholder="Name, series, SKU or UPC" shortcut />
        {tree.flat.length > 0 && (
          <select
            className="sh-input ad-cat-filter"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Filter by category"
            disabled={showingList}
          >
            <option value="">All categories</option>
            {tree.flat.map((c) => (
              <option key={c.id} value={c.id}>
                {indentLabel(c)}
              </option>
            ))}
          </select>
        )}
        <select
          className="sh-input ad-cat-filter"
          value={upcFilter}
          onChange={(e) => setUpcFilter(e.target.value as "" | "has" | "missing")}
          aria-label="Filter by UPC / JAN"
          disabled={showingList}
        >
          <option value="">Any UPC / JAN</option>
          <option value="has">Has UPC / JAN</option>
          <option value="missing">No UPC / JAN</option>
        </select>
        <label className="ad-plist__inline-check">
          <input type="checkbox" checked={inStock} disabled={showingList} onChange={(e) => setInStock(e.target.checked)} /> In stock only
        </label>
        <Button size="sm" variant="ghost" disabled={!rows.length} onClick={selectAllShown}>
          Select all shown ({rows.length})
        </Button>
      </Toolbar>
      {showingList && search.trim() && (
        <p className="ad-muted ad-sm">The search applies to the whole catalogue: untick “Show only this list” to use it.</p>
      )}
      {!showingList && items.data?.truncated && (
        <Banner tone="info">Only the first {items.data.items.length} products are shown: narrow the search or pick a category.</Banner>
      )}
      {(showingList ? detail.error : items.error) && (
        <Banner tone="error" action={{ label: "Try again", onClick: () => (showingList ? detail.refetch() : items.refetch()) }}>
          {errorMessage(showingList ? detail.error : items.error)}
        </Banner>
      )}

      <Card>
        <DataTable
          label="Products for the catalogue"
          columns={columns}
          rows={rows}
          rowKey={(r) => r.variationId}
          selection={selection}
          onSelectionChange={onSelectionChange}
          loading={showingList ? detail.isPending : items.isPending}
          minWidth={1230}
          empty={
            showingList
              ? "This list has no products for sale."
              : inStock
                ? "No products in stock match. Untick “In stock only” to see all."
                : "No products match."
          }
        />
      </Card>

      {skuProposal && (
        <SkuDialog
          variationIds={skuProposal.ids}
          first={skuProposal.preview}
          onClose={() => setSkuProposal(null)}
          onApplied={() => queryClient.invalidateQueries({ queryKey: KEY })}
        />
      )}
    </div>
  );
}

/**
 * A row's UPC / JAN box. Enter saves it (a USB scanner types the digits and presses Enter) and moves to the next row's box at once, so
 * the next scan lands in the next row even while this one is still saving; leaving the box saves a change too. The box is never
 * disabled while saving, so the digits of a fast scan are not lost. Each box shows its own "Saving…", error or warning. The 📷 button
 * reads the barcode with a phone's (or computer's) camera, or from a photo of it, and saves what it reads.
 */
function UpcInput({
  row,
  register,
  track,
  onSaved,
  onNext,
}: {
  row: ProductListRow;
  register: (id: string, el: HTMLInputElement | null) => void;
  /** Hands the save's request to the screen, so a download waits for it. */
  track: (p: Promise<unknown>) => void;
  onSaved: (variationId: string, upc: string | null) => void;
  onNext: (variationId: string) => void;
}) {
  const [savedUpc, setSavedUpc] = useState(row.upc ?? "");
  const [value, setValue] = useState(row.upc ?? "");
  const [seen, setSeen] = useState(row.upc);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  // the digits being saved now (null: none): one save at a time per box
  const inFlight = useRef<string | null>(null);
  // the UPC changed elsewhere (the list reloaded): show the new one, unless something is being typed or saved
  if (row.upc !== seen) {
    setSeen(row.upc);
    setSavedUpc(row.upc ?? "");
    if (!saving && value === savedUpc) setValue(row.upc ?? "");
  }

  const [scanning, setScanning] = useState(false);
  const shown = checkUpc(value);
  // `raw` is the box's text, or a code the camera just read (the box's state hasn't caught up with it yet)
  const save = async (moveOn: boolean, raw: string = value) => {
    const check = checkUpc(raw);
    // Nothing changed: move on without checking the format, as a stored code can be one this box wouldn't take (a 14-digit JAN).
    if (check.digits === savedUpc) {
      setError(null);
      if (value !== check.digits) setValue(check.digits);
      if (moveOn) onNext(row.variationId);
      return;
    }
    if (check.error) {
      setError(check.error);
      return;
    }
    if (inFlight.current != null) {
      // the code being saved: Enter again just moves on; another one waits for that save (the box says "Not saved" after it)
      if (moveOn && check.digits === inFlight.current) onNext(row.variationId);
      return;
    }
    const sent = raw;
    // set before moving on, so the blur that causes doesn't start a second save
    inFlight.current = check.digits;
    setSaving(true);
    setError(null);
    const request = api<{ upc: string | null; warnings: string[] }>(`${BASE}/upc`, {
      method: "PUT",
      body: JSON.stringify({ variationId: row.variationId, upc: check.digits }),
    });
    track(request);
    // straight away, not after the save: a scan made meanwhile belongs to the next row
    if (moveOn) onNext(row.variationId);
    try {
      const r = await request;
      setSavedUpc(r.upc ?? "");
      setSeen(r.upc);
      setValue((v) => (v === sent ? (r.upc ?? "") : v));
      setWarnings(r.warnings.length ? r.warnings : check.warning ? [check.warning] : []);
      onSaved(row.variationId, r.upc);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      inFlight.current = null;
      setSaving(false);
    }
  };

  const dirty = shown.digits !== savedUpc;
  // while a code is being typed, only say why it can't be saved once more digits won't help
  const hopeless = shown.error && (!/^\d*$/.test(shown.digits) || shown.digits.length > 13);
  const hintId = `upc-hint-${row.variationId}`;
  return (
    <span className="ad-plist__upc">
      <span className="ad-plist__upc-row">
        <input
          ref={(el) => register(row.variationId, el)}
          className="sh-input"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          value={value}
          placeholder="Scan or type"
          aria-label={`UPC / JAN for ${fullName(row)}`}
          aria-invalid={!!error || !!hopeless}
          aria-describedby={hintId}
          aria-busy={saving || undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void save(true);
          }}
          onBlur={() => {
            if (dirty && inFlight.current == null) void save(false);
          }}
        />
        <button
          type="button"
          className="sh-btn sh-btn--ghost ad-plist__scan"
          aria-label={`Scan the barcode of ${fullName(row)} with the camera`}
          title="Scan with the camera"
          onClick={() => setScanning(true)}
        >
          📷
        </button>
      </span>
      {scanning && (
        <Suspense fallback={null}>
          <BarcodeScanner
            onClose={() => setScanning(false)}
            onCode={(code) => {
              setScanning(false);
              setValue(code);
              setError(null);
              void save(false, code);
            }}
          />
        </Suspense>
      )}
      <span id={hintId} className="ad-plist__upc-note" aria-live="polite">
        {saving ? (
          <span className="ad-muted">Saving…</span>
        ) : error ? (
          <span className="ad-error">{error}</span>
        ) : dirty ? (
          <>
            {hopeless ? (
              <span className="ad-error">Not saved: {shown.error}</span>
            ) : (
              <span className="ad-muted">Not saved: Enter saves it</span>
            )}
            {shown.warning && <span className="ad-plist__warn">⚠ {shown.warning}</span>}
          </>
        ) : (
          warnings.map((w) => (
            <span key={w} className="ad-plist__warn">
              ⚠ {w}
            </span>
          ))
        )}
      </span>
    </span>
  );
}

/** The saved lists: save the ticked products under a name, open one again (today's prices and stock), update it or delete it. */
function SavedLists({
  ctx,
  lists,
  error,
  retry,
  openId,
  listName,
  setListName,
  partner,
  shareValue,
  selectedIds,
  updateIds,
  keptMissing,
  onOpen,
  onSaved,
  onDeleted,
}: {
  ctx: Ctx;
  lists: SavedListSummary[] | null;
  error: string | null;
  retry: () => void;
  openId: string | null;
  listName: string;
  setListName: (name: string) => void;
  partner: string;
  shareValue: number | null;
  /** The ticked products, for a new list. */
  selectedIds: string[];
  /** For Update: the ticked products plus the open list's items that can't be listed today, at their saved places. */
  updateIds: string[];
  /** How many of updateIds are those unlisted items. */
  keptMissing: number;
  onOpen: (id: string) => void;
  onSaved: (list: SavedList) => void;
  onDeleted: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<SavedListSummary | null>(null);
  const open = lists?.find((l) => l.id === openId) ?? null;
  const name = listName.trim() || suggestedListName(partner);
  const nameTooLong = name.length > MAX_LIST_NAME;
  const overLimit = selectedIds.length > MAX_SELECTION;
  const updateOverLimit = updateIds.length > MAX_SELECTION;
  const canSave = selectedIds.length > 0 && !overLimit && shareValue != null && !nameTooLong;
  const canUpdate = canSave && !updateOverLimit;

  const save = async (id: string | null) => {
    if (!(id ? canUpdate : canSave)) return;
    const variationIds = id ? updateIds : selectedIds;
    setBusy(id ?? "new");
    try {
      const body = JSON.stringify({ name, partner: partner.trim(), sharePercent: shareValue, variationIds });
      const r = await api<{ list: SavedList }>(id ? `${BASE}/saved/${encodeURIComponent(id)}` : `${BASE}/saved`, {
        method: id ? "PUT" : "POST",
        body,
      });
      onSaved(r.list);
      await queryClient.invalidateQueries({ queryKey: [...KEY, "saved"] });
      const count = r.list.variationIds.length;
      ctx.flash(`${id ? "Updated" : "Saved"} “${r.list.name}” (${count} item${count === 1 ? "" : "s"})`);
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (l: SavedListSummary) => {
    setBusy(l.id);
    try {
      await api(`${BASE}/saved/${encodeURIComponent(l.id)}`, { method: "DELETE" });
      onDeleted(l.id);
      queryClient.removeQueries({ queryKey: [...KEY, "saved", l.id] });
      await queryClient.invalidateQueries({ queryKey: [...KEY, "saved"] });
      ctx.flash(`Deleted “${l.name}”`);
      setDeleting(null);
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <div className="ad-plist__saved">
        <div className="ad-plist__save-row">
          <label className="ad-field">
            List name
            <input
              className="sh-input"
              value={listName}
              maxLength={80}
              placeholder={suggestedListName(partner)}
              onChange={(e) => setListName(e.target.value)}
            />
          </label>
          <Button variant="ghost" disabled={!canSave || !!busy} loading={busy === "new"} onClick={() => save(null)}>
            Save as a new list
          </Button>
          {open && (
            <Button variant="ghost" disabled={!canUpdate || !!busy} loading={busy === open.id} onClick={() => save(open.id)}>
              Update “{open.name}”
            </Button>
          )}
          {overLimit || (open && updateOverLimit) ? (
            <span className="ad-error ad-sm">
              {overLimit ? OVER_LIMIT_HINT : `With its ${keptMissing} items not for sale, the list would have more than ${MAX_SELECTION}.`}
            </span>
          ) : (
            nameTooLong && <span className="ad-error ad-sm">The name is too long: at most {MAX_LIST_NAME} characters.</span>
          )}
        </div>
        <p className="ad-muted ad-sm" style={{ margin: 0 }}>
          Saves the ticked products with the partner and share. Updating an open list replaces its products with the ones ticked now (and
          renames it to the name above){keptMissing > 0 ? ", keeping its items that are not for sale today" : ""}.
        </p>
        {error && (
          <Banner tone="error" action={{ label: "Try again", onClick: retry }}>
            {error}
          </Banner>
        )}
        {lists && lists.length === 0 && <EmptyState>No saved lists yet.</EmptyState>}
        {lists && lists.length > 0 && (
          <ul className="ad-plist__lists" aria-label="Saved lists">
            {lists.map((l) => (
              <li key={l.id} className={l.id === openId ? "is-open" : ""}>
                <span className="ad-acct__who">
                  <b>{l.name}</b>
                  <span className="ad-muted ad-sm">
                    {l.partner || "No partner"} · {l.sharePercent}% · {l.itemCount} item{l.itemCount === 1 ? "" : "s"} · updated{" "}
                    {dateLabel(l.updatedAt)}
                  </span>
                </span>
                <span className="ad-row-gap">
                  <Button size="sm" variant={l.id === openId ? "primary" : "ghost"} disabled={!!busy} onClick={() => onOpen(l.id)}>
                    {l.id === openId ? "Reopen" : "Open"}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setDeleting(l)} aria-label={`Delete ${l.name}`}>
                    Delete
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {deleting && (
        <ConfirmDialog
          title="Delete this list?"
          message={
            <>
              “{deleting.name}” ({deleting.itemCount} item{deleting.itemCount === 1 ? "" : "s"}) is deleted for good. The products
              themselves are not changed.
            </>
          }
          confirmLabel="Delete list"
          danger
          busy={busy === deleting.id}
          onConfirm={() => remove(deleting)}
          onCancel={() => setDeleting(null)}
        />
      )}
    </Card>
  );
}

/**
 * "Generate SKUs": asks the server which ticked items would get which 5-digit item id, shows that for a check, and saves it on Confirm
 * (in Square first, then here). Items that already have a SKU keep it.
 */
function SkuDialog({
  variationIds,
  first,
  onClose,
  onApplied,
}: {
  variationIds: string[];
  first: SkuPreview;
  onClose: () => void;
  onApplied: () => void;
}) {
  const [preview, setPreview] = useState<SkuPreview>(first);
  const [result, setResult] = useState<SkuResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // the ids were taken since the preview (another tab, a sync): nothing was saved, so preview again
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);

  const previewAgain = async () => {
    setBusy(true);
    setError(null);
    try {
      setPreview(await skuPreview(variationIds));
      setStale(false);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!preview.assignments.length) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<SkuResult>(`${BASE}/skus/apply`, {
        method: "POST",
        body: JSON.stringify({ assignments: preview.assignments.map(({ variationId, sku }) => ({ variationId, sku })) }),
      });
      setResult(r);
      onApplied();
    } catch (e) {
      if (statusOf(e) === 409) setStale(true);
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const footer = result ? (
    <Button onClick={onClose}>Done</Button>
  ) : (
    <>
      <Button variant="ghost" onClick={onClose} disabled={busy}>
        Cancel
      </Button>
      {stale ? (
        <Button onClick={previewAgain} loading={busy}>
          Preview again
        </Button>
      ) : (
        <Button onClick={apply} loading={busy} disabled={!preview.assignments.length}>
          {preview.assignments.length ? `Save ${preview.assignments.length} SKU${preview.assignments.length === 1 ? "" : "s"}` : "Save"}
        </Button>
      )}
    </>
  );

  return (
    <Dialog title="Generate SKUs" onClose={onClose} size="lg" dismissable={!busy} footer={footer}>
      <div className="ad-plist__dialog">
        {error && <Banner tone="error">{error}</Banner>}
        {result ? (
          <>
            <p style={{ margin: 0 }}>
              <b>
                {result.saved.length} SKU{result.saved.length === 1 ? "" : "s"} saved
              </b>
              {result.failed.length > 0 && `, ${result.failed.length} failed`}.
            </p>
            {result.failed.length > 0 && (
              <ul className="ad-plist__results">
                {result.failed.map((f) => (
                  <li key={f.variationId}>
                    <b>{f.name}</b>: <span className="ad-error">{f.error}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <>
            <p style={{ margin: 0 }}>
              {preview.assignments.length
                ? `These ${preview.assignments.length} item${preview.assignments.length === 1 ? "" : "s"} get a new 5-digit item id, saved in Square and here:`
                : "None of the ticked items need a new SKU."}
            </p>
            {preview.assignments.length > 0 && (
              <ul className="ad-plist__results">
                {preview.assignments.map((a) => (
                  <li key={a.variationId}>
                    <span className="ad-plist__code">{a.sku}</span> {a.name}
                  </li>
                ))}
              </ul>
            )}
            {preview.skipped.length > 0 && (
              <details className="ad-photoq__skipped" open={!preview.assignments.length}>
                <summary>{preview.skipped.length} skipped (kept as they are)</summary>
                <ul>
                  {preview.skipped.map((s) => (
                    <li key={s.variationId}>
                      {s.name || s.variationId}: {s.reason}
                      {s.sku ? ` (${s.sku})` : ""}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
