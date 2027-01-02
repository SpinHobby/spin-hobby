import { DragEvent, Suspense, lazy, useEffect, useRef, useState } from "react";
import { loadPhotoEditor } from "./photoEditorChunk";
import type { GleamResult } from "@gleamshelf/react";
import { api } from "../../lib/api";
import { money, statusLabel } from "../format";
import { useEscape } from "../hooks";
import { ProductCard, type CardActions } from "../storefront/ProductViews";
import type { PhotoSide, Product } from "../types";
import { formatBytes, prepareImage, preparedFromBlob, uploadedWithin, uploadPrepared } from "./image";
import { CategorySelect } from "./Categories";
import { cleanBarcode } from "./barcode";
import { SeriesSelect } from "./SeriesSelect";
import { PolishOptions, type PolishChoice } from "./PolishOptions";
import { polishPhoto, type StickerBox } from "./polish";
import { useSeriesList } from "./seriesList";
import { PhotoAltTexts } from "./PhotoAltTexts";
import { PhotoFrameEditor } from "./PhotoFrameEditor";
import { PhotoFocusEditor } from "./PhotoFocusEditor";
import { usePhotoFrames } from "./photoFrames";
import { madeSmallerNote, shopPhotoSide, WEBSITE_ONLY_SIDE } from "./photoSize";
import { changedStock, newAdditionKey } from "./stockChange";
import type { Ctx } from "./Screens";

const PREVIEW: CardActions = {
  currency: "CAD",
  inCart: () => false,
  wished: () => false,
  onAdd: () => {},
  onNotify: () => {},
  onWish: () => {},
  onOpen: () => {},
};
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
// The photo editor is only downloaded when someone opens it.
const PhotoEditor = lazy(loadPhotoEditor);
// So is the barcode scanner (it carries its own decoder).
const BarcodeScanner = lazy(() => import("./BarcodeScanner"));

// ---------------------------------------------------------------- photos

/** Drop or pick photos; each is shrunk in the browser, then uploaded. First photo is the cover. */
export function PhotoUploader({
  urls,
  onChange,
  folder = "products",
  shopSide = null,
  max = 6,
  single = false,
  selection,
  framing,
}: {
  urls: string[];
  /** `edited`: the photo that was edited, and the new one now in its place. */
  onChange: (urls: string[], edited?: { from: string; to: string }) => void;
  folder?: "products" | "slides";
  /** The size the shop keeps product photos at in Square; null for a product that is only in our database (homepage slides have their own). */
  shopSide?: PhotoSide | null;
  max?: number;
  single?: boolean;
  /** When given, every photo gets a tick box so several can be picked for a batch step. */
  selection?: { selected: Set<string>; onToggle: (url: string) => void };
  /**
   * A saved product's photos can be positioned in their square on the shop (⤧) and described (alt text). `saved`: the photos the
   * product has now; one just added can be once the product is saved.
   */
  framing?: { productId: string; saved: string[]; flash?: (message: string) => void };
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const limit = single ? 1 : max;
  const frames = usePhotoFrames(framing?.productId);
  const canFrame = (url: string) => !!framing?.saved.includes(url);
  // the photo whose face is being marked (PhotoFocusEditor)
  const [facing, setFacing] = useState<string | null>(null);

  /** Uploads the edited photo and puts it in place of the one that was opened. */
  const saveEdit = async (index: number, result: GleamResult) => {
    setEditing(null);
    setError("");
    setNote("");
    setBusy("Uploading edited photo…");
    try {
      const prepared = await preparedFromBlob(result.blob, result.width, result.height);
      const url = await uploadPrepared(prepared, folder);
      onChange(
        urls.map((u, k) => (k === index ? url : u)),
        { from: urls[index]!, to: url },
      );
      setNote(madeSmallerNote(prepared));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const add = async (files: FileList | File[]) => {
    const list = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, Math.max(limit - (single ? 0 : urls.length), 0));
    if (!list.length) {
      if (files.length) setError("Choose image files.");
      return;
    }
    setError("");
    setNote("");
    const added: string[] = [];
    let before = 0;
    let after = 0;
    const smaller: string[] = [];
    try {
      for (const [i, file] of list.entries()) {
        setBusy(`Optimizing ${list.length > 1 ? `${i + 1}/${list.length}` : "photo"}…`);
        const prepared = await prepareImage(file, folder === "slides" ? 1600 : (shopSide ?? WEBSITE_ONLY_SIDE));
        setBusy(`Uploading ${list.length > 1 ? `${i + 1}/${list.length}` : "photo"}…`);
        added.push(await uploadPrepared(prepared, folder));
        before += prepared.originalBytes;
        after += prepared.blob.size;
        smaller.push(madeSmallerNote(prepared));
      }
      onChange(single ? added.slice(0, 1) : [...urls, ...added]);
      setNote([`Optimized ${formatBytes(before)} → ${formatBytes(after)}.`, ...smaller].filter(Boolean).join(" "));
    } catch (e) {
      setError(errMsg(e));
      if (added.length) onChange(single ? added.slice(0, 1) : [...urls, ...added]);
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!busy) add(e.dataTransfer.files);
  };
  const move = (i: number) => {
    const next = [...urls];
    const [x] = next.splice(i, 1);
    next.unshift(x);
    onChange(next);
  };
  const remove = (i: number) => onChange(urls.filter((_, k) => k !== i));
  const full = urls.length >= limit && !single;

  return (
    <div className="ad-photos">
      {urls.length > 0 && (
        <div className={`ad-photos__grid ${single ? "is-single" : ""}`}>
          {urls.map((url, i) => (
            <div key={url} className="ad-photos__item">
              <img src={url} alt="" />
              {selection && (
                <label className="ad-photos__pick" title="Select this photo">
                  <input
                    type="checkbox"
                    checked={selection.selected.has(url)}
                    onChange={() => selection.onToggle(url)}
                    aria-label={`Select photo ${i + 1}`}
                  />
                </label>
              )}
              {!single && i === 0 && <span className="ad-photos__cover">Cover</span>}
              {frames.frames[url] && canFrame(url) && (
                <span className="ad-photos__clear ad-photos__clear--right" title="Moved or zoomed inside its square on the shop">
                  Positioned
                </span>
              )}
              <div className="ad-photos__actions">
                {canFrame(url) && (
                  <button
                    type="button"
                    onClick={() => frames.setFraming(frames.framing === url ? null : url)}
                    disabled={!!busy}
                    title="Position: choose the part of the photo that shows in its square on the shop"
                    aria-label="Position photo"
                    aria-pressed={frames.framing === url}
                  >
                    ⤧
                  </button>
                )}
                {canFrame(url) && (
                  <button
                    type="button"
                    onClick={() => setFacing(facing === url ? null : url)}
                    disabled={!!busy}
                    title="Face: mark the character's face, for where this photo is shown large and cropped (home page banner)"
                    aria-label="Mark the face"
                    aria-pressed={facing === url}
                  >
                    ◎
                  </button>
                )}
                <button type="button" onClick={() => setEditing(i)} disabled={!!busy} title="Edit photo" aria-label="Edit photo">
                  ✎
                </button>
                {!single && i > 0 && (
                  <button type="button" onClick={() => move(i)} title="Make cover photo">
                    ★
                  </button>
                )}
                <button type="button" onClick={() => remove(i)} aria-label="Remove photo">
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {facing && framing && canFrame(facing) && (
        <PhotoFocusEditor key={facing} productId={framing.productId} url={facing} onClose={() => setFacing(null)} />
      )}
      {frames.framing && canFrame(frames.framing) && (
        <PhotoFrameEditor
          key={frames.framing}
          url={frames.framing}
          initial={frames.frames[frames.framing]}
          busy={frames.saving}
          error={frames.error}
          onSave={(frame) => void frames.save(frames.framing!, frame)}
          onCancel={() => frames.setFraming(null)}
        />
      )}
      {framing && <PhotoAltTexts productId={framing.productId} urls={urls.filter(canFrame)} flash={framing.flash} />}
      {!full && (
        <button
          type="button"
          className={`ad-drop ${dragging ? "is-over" : ""}`}
          disabled={!!busy}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={drop}
        >
          <span className="ad-drop__icon" aria-hidden>
            {busy ? "⏳" : "📷"}
          </span>
          <span className="ad-drop__title">{busy || (single ? (urls.length ? "Replace photo" : "Add photo") : "Add photos")}</span>
          {!busy && <span className="ad-drop__hint">Drop here or click · resized automatically before upload</span>}
        </button>
      )}
      <input ref={input} type="file" accept="image/*" multiple={!single} hidden onChange={(e) => e.target.files && add(e.target.files)} />
      {note && !error && <span className="ad-photos__note">{note}</span>}
      {error && <span className="ad-error">{error}</span>}
      {editing !== null && urls[editing] && (
        <Suspense fallback={null}>
          <PhotoEditor
            url={urls[editing]}
            folder={folder}
            shopSide={shopSide}
            onCancel={() => setEditing(null)}
            onDone={(r) => saveEdit(editing, r)}
          />
        </Suspense>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- stock

export function StockField({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const tracked = value !== null;
  const set = (n: number) => onChange(Math.max(0, Math.min(100000, Math.round(n || 0))));
  return (
    <div className="ad-stock">
      <div className="ad-stock__row">
        <div className="ad-stepper" aria-disabled={!tracked}>
          <button type="button" onClick={() => set((value ?? 0) - 1)} disabled={!tracked || (value ?? 0) <= 0} aria-label="One less">
            −
          </button>
          <input
            inputMode="numeric"
            value={tracked ? String(value) : "∞"}
            disabled={!tracked}
            aria-label="Units in stock"
            onChange={(e) => set(Number(e.target.value.replace(/\D/g, "")))}
          />
          <button type="button" onClick={() => set((value ?? 0) + 1)} disabled={!tracked} aria-label="One more">
            +
          </button>
        </div>
        <span className="ad-muted ad-sm">{!tracked ? "Always available" : value === 0 ? "Sold out" : `${value} in stock`}</span>
      </div>
      <label className="ad-check-inline">
        <input type="checkbox" checked={!tracked} onChange={(e) => onChange(e.target.checked ? null : 1)} />
        Don't track stock (made to order / unlimited)
      </label>
    </div>
  );
}

// ---------------------------------------------------------------- add product

interface Draft {
  name: string;
  price: string;
  compareAt: string;
  stock: number | null;
  photos: string[];
  preorder: boolean;
  release: string;
  orderBy: string;
  series: string;
  jan: string;
  maxPer: string;
  featured: boolean;
  description: string;
  categoryId: string | null;
  /** In a sealed box: the box artwork can be used as the main photo. */
  sealed: boolean;
  /** The category name in Square (suggested by the AI, editable). */
  squareCategory: string;
  crop: ArtworkCrop | null;
  useArtwork: boolean;
  hidden: boolean;
  /** Create it in Square (the default), or keep it only in our own database. */
  inSquare: boolean;
}
interface ArtworkCrop {
  x: number;
  y: number;
  width: number;
  height: number;
  rotationDegrees: number;
}
interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  monthSpendUsd: number;
  monthStopUsd: number;
}
interface AiDraft {
  title: string;
  description: string;
  category: string;
  artworkCrop?: ArtworkCrop;
  barcode?: string;
  series?: string;
  seriesIsNew?: boolean;
  usage?: AiUsage;
}
/** "2,621 in + 167 out tokens, about $0.017 (this month $1.53 of the $30 limit)". */
const usageText = (u: AiUsage) =>
  `${u.inputTokens.toLocaleString()} in + ${u.outputTokens.toLocaleString()} out tokens, about $${u.costUsd.toFixed(3)} (this month $${u.monthSpendUsd.toFixed(2)} of the $${u.monthStopUsd} limit)`;
interface ExistingProduct {
  id: string;
  name: string;
  source: "square" | "manual";
  stockCount: number | null;
  isActive: boolean;
}
const EMPTY: Draft = {
  name: "",
  price: "",
  compareAt: "",
  stock: 1,
  photos: [],
  preorder: false,
  release: "",
  orderBy: "",
  series: "",
  jan: "",
  maxPer: "",
  featured: false,
  description: "",
  categoryId: null,
  sealed: true,
  squareCategory: "",
  crop: null,
  useArtwork: true,
  hidden: false,
  inSquare: true,
};

const toCents = (v: string) => (v.trim() ? Math.round(Number(v) * 100) : null);

export function AddProductDrawer({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  useEscape(onClose);
  // without Square (a local copy of the shop with no keys) a product is kept in our database only
  const squareConnected = !!ctx.data.readiness?.appAndLocationConnected;
  const [d, setD] = useState<Draft>({ ...EMPTY, inSquare: squareConnected });
  const [saving, setSaving] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [touched, setTouched] = useState(false);
  const [ai, setAi] = useState<{ state: "idle" | "working" | "done" | "failed"; note: string }>({ state: "idle", note: "" });
  const [scanning, setScanning] = useState(false);
  const [choice, setChoice] = useState<PolishChoice>({ removeBackground: true, removeStickers: false, text: false });
  const [keepOriginal, setKeepOriginal] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set()); // photos picked for the free steps
  const [existing, setExisting] = useState<ExistingProduct | null>(null);
  const { list: seriesList } = useSeriesList();
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const code = cleanBarcode(d.jan);
  const codeBad = d.inSquare && d.jan.trim() !== "" && !code;

  const toggleSelected = (url: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });

  /**
   * Runs what the admin ticked, and only that. The free step (green-backdrop cut-out) works on every selected photo
   * (or the cover when none is selected) and never uses the AI. The AI steps, writing the title and painting over a
   * price sticker, look at the cover photo only; ticked together they go out as one cheaper request.
   */
  const runPolish = async () => {
    const urls = d.photos;
    if (!urls[0]) {
      setAi({ state: "failed", note: "Add a photo first." });
      return;
    }
    const wantText = choice.text;
    const backdropOn = new Set<number>();
    if (choice.removeBackground) {
      const picked = urls.map((u, i) => (selected.has(u) ? i : -1)).filter((i) => i >= 0);
      for (const i of picked.length ? picked : [0]) backdropOn.add(i);
    }
    const work = new Set<number>(backdropOn);
    if (choice.removeStickers) work.add(0);
    setAi({ state: "working", note: "Working on the photos…" });
    try {
      let stickers: StickerBox[] | undefined;
      let spent = 0;
      const notes: string[] = [];
      if (wantText) {
        const form = new FormData();
        // the AI is paid by the size of the picture, and 1200 px (prepareImage's own size) is what the price on the button is for
        const cover = await (await fetch(urls[0])).blob();
        form.append("photo", (await prepareImage(new File([cover], "photo", { type: cover.type }))).blob, "photo.webp");
        form.append("condition", d.sealed ? "sealed" : "used");
        if (choice.removeStickers) form.append("findStickers", "true");
        const r = await api<AiDraft & { stickers?: StickerBox[] }>("/cashier/identify", { method: "POST", body: form });
        stickers = choice.removeStickers ? (r.stickers ?? []) : undefined;
        // Asked for explicitly, so the suggestion replaces what is there (except a barcode already scanned or typed).
        setD((x) => ({
          ...x,
          name: r.title,
          description: r.description,
          squareCategory: r.category,
          crop: r.artworkCrop ?? null,
          jan: x.jan || r.barcode || "",
          series: r.series ?? x.series,
        }));
        if (r.usage) {
          spent += r.usage.costUsd;
          notes.push(`Title and description written. Used ${usageText(r.usage)}.`);
        }
      }
      const next = [...urls];
      const originals: string[] = [];
      let removed = 0;
      let missing = 0;
      let stickersFilled = 0;
      const order = [...work].sort((x, y) => x - y);
      for (const [n, i] of order.entries()) {
        setAi({ state: "working", note: order.length > 1 ? `Working on photo ${n + 1} of ${order.length}…` : "Working on the photo…" });
        const coverStickers = i === 0 && choice.removeStickers;
        const { blob, report } = await polishPhoto(await (await fetch(urls[i])).blob(), {
          removeBackground: backdropOn.has(i),
          removeStickers: coverStickers,
          stickers: coverStickers ? stickers : undefined,
        });
        next[i] = await uploadPrepared(await preparedFromBlob(blob, 0, 0), "products");
        if (keepOriginal) originals.push(urls[i]);
        if (backdropOn.has(i)) {
          if (report.backgroundRemoved) removed += 1;
          else missing += 1;
        }
        if (report.usage) spent += report.usage.costUsd;
        stickersFilled += report.stickersFilled;
      }
      if (order.length) setD((x) => ({ ...x, photos: [...next, ...originals].slice(0, 8) }));
      setSelected(new Set());
      if (choice.removeBackground)
        notes.push(
          `Green backdrop removed from ${removed} photo${removed === 1 ? "" : "s"}${missing ? `; ${missing} had no green backdrop, so ${missing === 1 ? "it was" : "they were"} left as ${missing === 1 ? "it is" : "they are"}` : ""}.`,
        );
      if (choice.removeStickers)
        notes.push(
          stickersFilled
            ? `${stickersFilled} sticker${stickersFilled === 1 ? "" : "s"} painted over on the cover photo.`
            : "No shop sticker was found on the cover photo.",
        );
      setAi({ state: "done", note: `${notes.join(" ")}${spent ? ` Total about $${spent.toFixed(3)}.` : " Nothing was charged."}` });
    } catch (e) {
      setAi({ state: "failed", note: `${errMsg(e)}` });
    }
  };
  // The AI only runs when the admin asks for it (each suggestion costs a few cents).
  const onPhotos = (urls: string[]) => set("photos", urls);

  // Is this barcode already a product? Then adding more stock beats making a second listing.
  useEffect(() => {
    setExisting(null);
    if (!code || !d.inSquare) return;
    let current = true;
    api<{ product: ExistingProduct | null }>(`/admin/products/by-barcode/${code}`)
      .then((r) => {
        if (current) setExisting(r.product);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [code, d.inSquare]);

  // names one addition: pressing again after an error sends the same name, so units the server did add are not added twice.
  // True only for products kept in Square, the only ones with this button: for a hand-entered one the server adds the units every time
  const addition = useRef({ what: "", key: "" });
  const addToExisting = async () => {
    if (!existing) return;
    const quantity = Math.max(1, d.stock ?? 1);
    const what = `${existing.id} ${quantity}`;
    if (addition.current.what !== what) addition.current = { what, key: newAdditionKey() };
    setSaving(true);
    try {
      const r = await api<{ stockCount: number }>(`/admin/products/${encodeURIComponent(existing.id)}/add-stock`, {
        method: "POST",
        body: JSON.stringify({ quantity, requestKey: addition.current.key }),
      });
      addition.current = { what: "", key: "" };
      ctx.reload();
      ctx.flash(`${existing.name}: stock is now ${r.stockCount}`);
      setD({ ...EMPTY, categoryId: d.categoryId, inSquare: squareConnected });
      setAi({ state: "idle", note: "" });
      setTouched(false);
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const price = toCents(d.price);
  const compare = toCents(d.compareAt);
  const errors: Partial<Record<keyof Draft, string>> = {};
  if (!d.name.trim()) errors.name = "Required";
  if (!price || !Number.isFinite(price) || price <= 0) errors.price = "Enter a price";
  if (compare !== null && (!Number.isFinite(compare) || (price && compare <= price))) errors.compareAt = "Must be higher than the price";
  if (d.preorder && !d.orderBy) errors.orderBy = "Required for pre-orders";
  if (d.maxPer && (!Number.isInteger(Number(d.maxPer)) || Number(d.maxPer) < 1)) errors.maxPer = "Whole number";
  if (codeBad) errors.jan = "Not a valid barcode";
  const valid = Object.keys(errors).length === 0;
  const show = (k: keyof Draft) => (touched ? errors[k] : undefined);

  const preview: Product = {
    id: "preview",
    variationId: "preview-v",
    name: d.name || "Product name",
    series: d.series || null,
    character: null,
    category: ctx.data.categories.find((c) => c.id === d.categoryId)?.name ?? null,
    images: d.photos,
    priceCents: price && price > 0 ? price : 0,
    compareAtCents: compare && price && compare > price ? compare : null,
    currency: "CAD",
    status: d.preorder
      ? "pre"
      : d.stock === null
        ? "in"
        : d.stock <= 0
          ? "out"
          : d.stock <= ctx.data.settings.low_stock_threshold
            ? "low"
            : "in",
    stockCount: d.stock,
    releaseMonth: d.release || null,
    orderByDate: d.orderBy || null,
    rank: null,
    maxPerCustomer: d.maxPer ? Number(d.maxPer) : null,
  };

  const save = async (addAnother: boolean) => {
    setTouched(true);
    if (!valid) return;
    setSaving(true);
    const body = {
      name: d.name.trim(),
      priceCents: price,
      compareAtCents: compare,
      stockCount: d.stock,
      imageUrls: d.photos,
      availability: d.preorder ? "preorder" : "auto",
      releaseMonth: d.release || null,
      orderByDate: d.orderBy || null,
      series: d.series.trim() || null,
      janCode: d.jan.trim() || null,
      maxPerCustomer: d.maxPer ? Number(d.maxPer) : null,
      isFeatured: d.featured,
      description: d.description.trim() || null,
      categoryId: d.categoryId,
    };
    try {
      if (d.inSquare) {
        await api("/admin/products/quick-add", {
          method: "POST",
          body: JSON.stringify({
            ...body,
            janCode: null,
            barcode: code,
            category: d.squareCategory.trim() || null,
            hidden: d.hidden,
            artworkCrop: d.sealed && d.useArtwork ? d.crop : null,
          }),
        });
      } else {
        // they were uploaded at the size for Square if this was chosen after adding them
        const imageUrls: string[] = [];
        for (const url of d.photos) imageUrls.push(await uploadedWithin(url, WEBSITE_ONLY_SIDE));
        await api("/admin/products", { method: "POST", body: JSON.stringify({ ...body, imageUrls }) });
      }
      ctx.reload();
      ctx.flash(`${body.name} added${d.inSquare ? " to Square and the shop" : " to the shop"}`);
      if (addAnother) {
        setD({ ...EMPTY, categoryId: d.categoryId, inSquare: d.inSquare });
        setAi({ state: "idle", note: "" });
        setTouched(false);
      } else onClose();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="sh-overlay" onClick={onClose} />
      <aside className="sh-drawer ad-drawer--wide" role="dialog" aria-modal="true" aria-label="Add product">
        <div className="sh-drawer__head">
          <span>Add product</span>
          <button type="button" className="sh-icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="sh-drawer__body ad-add">
          <div className="ad-add__form">
            <section className="ad-add__section">
              <div className="ad-label">Photos</div>
              <PhotoUploader
                urls={d.photos}
                shopSide={d.inSquare ? shopPhotoSide(ctx.data.settings) : null}
                onChange={onPhotos}
                selection={d.inSquare ? { selected, onToggle: toggleSelected } : undefined}
              />
              {d.inSquare && (
                <>
                  <div className="ad-seg" role="group" aria-label="Condition">
                    <button type="button" className={d.sealed ? "is-active" : ""} onClick={() => set("sealed", true)}>
                      Sealed in box
                    </button>
                    <button type="button" className={!d.sealed ? "is-active" : ""} onClick={() => set("sealed", false)}>
                      Opened / loose
                    </button>
                  </div>
                  {d.photos[0] && (
                    <div className="ad-polish-box">
                      <div className="ad-label" style={{ margin: 0 }}>
                        Improve with these steps <span className="ad-muted">· nothing that costs money runs unless you tick it</span>
                      </div>
                      <PolishOptions
                        choice={choice}
                        onChange={setChoice}
                        showText
                        busy={ai.state === "working"}
                        onRun={runPolish}
                        selection={{
                          count: d.photos.filter((u) => selected.has(u)).length,
                          total: d.photos.length,
                          onAll: () => setSelected(new Set(d.photos)),
                          onNone: () => setSelected(new Set()),
                        }}
                      />
                      <label className="ad-check-inline">
                        <input type="checkbox" checked={keepOriginal} onChange={(e) => setKeepOriginal(e.target.checked)} />
                        Keep my original photos as extra pictures
                      </label>
                    </div>
                  )}
                  {ai.state !== "idle" && (
                    <div className={`ad-ai ad-ai--${ai.state}`} role="status">
                      <span>
                        {ai.state === "working" ? "✨ " : ai.state === "done" ? "✨ " : "⚠ "}
                        {ai.note}
                      </span>
                    </div>
                  )}
                  {d.sealed && d.crop && (
                    <label className="ad-check-inline">
                      <input type="checkbox" checked={d.useArtwork} onChange={(e) => set("useArtwork", e.target.checked)} />
                      Use the picture printed on the box as the main photo (your photo is kept as the next one)
                    </label>
                  )}
                </>
              )}
            </section>

            <section className="ad-add__section">
              <label className={`ad-field ${show("name") ? "has-error" : ""}`}>
                <span className="ad-field__top">Name {show("name") && <em>{show("name")}</em>}</span>
                <input
                  className="sh-input"
                  autoFocus
                  placeholder="e.g. Rem 1/7 Scale Figure"
                  value={d.name}
                  onChange={(e) => set("name", e.target.value)}
                  maxLength={200}
                />
              </label>
              <div className="ad-grid2">
                <CategorySelect ctx={ctx} value={d.categoryId} onChange={(id) => set("categoryId", id)} />
                <SeriesSelect value={d.series} onChange={(name) => set("series", name)} list={seriesList} />
              </div>
              <label className="ad-field">
                Description
                <textarea
                  className="sh-input"
                  rows={3}
                  value={d.description}
                  onChange={(e) => set("description", e.target.value)}
                  maxLength={2000}
                />
              </label>
              <div className="ad-grid2">
                <label className={`ad-field ${show("jan") ? "has-error" : ""}`}>
                  <span className="ad-field__top">Barcode {show("jan") && <em>{show("jan")}</em>}</span>
                  <span className="ad-barcode">
                    <input
                      className="sh-input"
                      inputMode="numeric"
                      placeholder="scan or type"
                      value={d.jan}
                      onChange={(e) => set("jan", e.target.value.replace(/[^\d\s-]/g, ""))}
                      maxLength={20}
                    />
                    <button type="button" className="sh-btn sh-btn--ghost" onClick={() => setScanning(true)}>
                      📷 Scan
                    </button>
                  </span>
                </label>
                {d.inSquare && (
                  <label className="ad-field">
                    Category in Square
                    <input
                      className="sh-input"
                      placeholder="e.g. Figures"
                      value={d.squareCategory}
                      onChange={(e) => set("squareCategory", e.target.value)}
                      maxLength={120}
                    />
                  </label>
                )}
              </div>
              {existing && (
                <div className="ad-callout" role="status">
                  <span>
                    <b>Already in your catalog:</b> {existing.name} (
                    {existing.stockCount == null ? "stock not tracked" : `${existing.stockCount} in stock`}).
                  </span>
                  {existing.source === "square" && (
                    <button type="button" className="ad-link" onClick={addToExisting} disabled={saving}>
                      Add {Math.max(1, d.stock ?? 1)} to its stock instead
                    </button>
                  )}
                </div>
              )}
              {scanning && (
                <Suspense fallback={null}>
                  <BarcodeScanner
                    onClose={() => setScanning(false)}
                    onCode={(c) => {
                      set("jan", c);
                      setScanning(false);
                    }}
                  />
                </Suspense>
              )}
            </section>

            <section className="ad-add__section">
              <div className="ad-grid2">
                <label className={`ad-field ${show("price") ? "has-error" : ""}`}>
                  <span className="ad-field__top">Price (CAD) {show("price") && <em>{show("price")}</em>}</span>
                  <div className="ad-money">
                    <span>$</span>
                    <input
                      className="sh-input"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={d.price}
                      onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, ""))}
                    />
                  </div>
                </label>
                <label className={`ad-field ${show("compareAt") ? "has-error" : ""}`}>
                  <span className="ad-field__top">
                    Original price {show("compareAt") ? <em>{show("compareAt")}</em> : <small>for a sale</small>}
                  </span>
                  <div className="ad-money">
                    <span>$</span>
                    <input
                      className="sh-input"
                      inputMode="decimal"
                      placeholder="optional"
                      value={d.compareAt}
                      onChange={(e) => set("compareAt", e.target.value.replace(/[^\d.]/g, ""))}
                    />
                  </div>
                </label>
              </div>
            </section>

            <section className="ad-add__section">
              <div className="ad-seg" role="group" aria-label="Availability">
                <button type="button" className={!d.preorder ? "is-active" : ""} onClick={() => set("preorder", false)}>
                  In stock now
                </button>
                <button type="button" className={d.preorder ? "is-active" : ""} onClick={() => set("preorder", true)}>
                  Pre-order
                </button>
              </div>
              {d.preorder ? (
                <div className="ad-grid2">
                  <label className="ad-field">
                    Release month
                    <input className="sh-input" type="month" value={d.release} onChange={(e) => set("release", e.target.value)} />
                  </label>
                  <label className={`ad-field ${show("orderBy") ? "has-error" : ""}`}>
                    <span className="ad-field__top">Order by {show("orderBy") && <em>{show("orderBy")}</em>}</span>
                    <input className="sh-input" type="date" value={d.orderBy} onChange={(e) => set("orderBy", e.target.value)} />
                  </label>
                </div>
              ) : (
                <div className="ad-field">
                  Stock
                  <StockField value={d.stock} onChange={(v) => set("stock", v)} />
                </div>
              )}
            </section>

            <button type="button" className="ad-link ad-add__more" onClick={() => setShowMore((v) => !v)}>
              {showMore ? "− Fewer details" : "+ More details (limits, featured, hide, where it is kept)"}
            </button>
            {showMore && (
              <section className="ad-add__section">
                <div className="ad-grid2">
                  <label className={`ad-field ${show("maxPer") ? "has-error" : ""}`}>
                    <span className="ad-field__top">Max per customer {show("maxPer") && <em>{show("maxPer")}</em>}</span>
                    <input
                      className="sh-input"
                      inputMode="numeric"
                      placeholder="No limit"
                      value={d.maxPer}
                      onChange={(e) => set("maxPer", e.target.value.replace(/\D/g, ""))}
                    />
                  </label>
                </div>
                <label className="ad-check-inline">
                  <input type="checkbox" checked={d.featured} onChange={(e) => set("featured", e.target.checked)} />
                  Feature on the homepage and at the top of the catalog
                </label>
                {d.inSquare && (
                  <label className="ad-check-inline">
                    <input type="checkbox" checked={d.hidden} onChange={(e) => set("hidden", e.target.checked)} />
                    Keep it off the website for now (it is still created in Square)
                  </label>
                )}
                {squareConnected ? (
                  <label className="ad-check-inline">
                    <input
                      type="checkbox"
                      checked={!d.inSquare}
                      onChange={(e) => {
                        set("inSquare", !e.target.checked);
                        if (e.target.checked) setAi({ state: "idle", note: "" });
                      }}
                    />
                    Keep it only in our database (don't create it in Square)
                  </label>
                ) : (
                  <span className="ad-muted ad-sm">Square isn't connected here, so the product is kept in our database only.</span>
                )}
              </section>
            )}
          </div>

          <aside className="ad-add__preview">
            <div className="ad-preview">
              <div className="ad-preview__label">
                <span className="ad-dot" style={{ background: "var(--teal)" }} />
                Storefront preview
              </div>
              <div className="sf ad-preview__stage">
                <div className="ad-preview__card">
                  <ProductCard p={preview} a={PREVIEW} />
                </div>
              </div>
              <div className="ad-preview__meta">
                <span>
                  <b>Shoppers see:</b> {price ? `${money(price)} · ` : ""}
                  {statusLabel(preview)}
                </span>
              </div>
            </div>
          </aside>
        </div>
        <div className="sh-drawer__foot">
          {touched && !valid && (
            <span className="ad-error" style={{ marginRight: "auto" }}>
              Fix the highlighted fields
            </span>
          )}
          <button type="button" className="sh-btn sh-btn--ghost" onClick={() => save(true)} disabled={saving || ai.state === "working"}>
            Save & add another
          </button>
          <button type="button" className="sh-btn" onClick={() => save(false)} disabled={saving}>
            {saving ? (d.inSquare ? "Adding to Square…" : "Saving…") : d.inSquare ? "Add to Square" : "Add to shop"}
          </button>
        </div>
      </aside>
    </>
  );
}

// ---------------------------------------------------------------- inline stock for the products table

export function InlineStock({ ctx, p, onChange }: { ctx: Ctx; p: Product; onChange?: (stockCount: number | null) => void }) {
  const [busy, setBusy] = useState(false);
  const change = async (delta: number) => {
    setBusy(true);
    const update = (stockCount: number | null) => {
      onChange?.(stockCount);
      ctx.setData((x) => ({
        ...x,
        products: x.products.map((q) =>
          q.id === p.id
            ? {
                ...q,
                stockCount,
                status: stockCount === null ? "in" : stockCount <= 0 ? "out" : stockCount <= x.settings.low_stock_threshold ? "low" : "in",
              }
            : q,
        ),
      }));
    };
    let known = p.stockCount;
    for (let first = true; ; first = false) {
      const next = Math.max(0, (known ?? 0) + delta);
      update(next);
      try {
        if (next !== known)
          await api(`/admin/products/${encodeURIComponent(p.id)}/catalog`, {
            method: "PATCH",
            body: JSON.stringify({ stockCount: next, expectedStock: known }),
          });
        break;
      } catch (e) {
        // the count moved since this page loaded it (a sale): "one more" is then one more than there is now, tried once again
        const changed = changedStock(e);
        if (changed) known = changed.stockCount;
        if (changed && known !== null && first) continue;
        update(known);
        ctx.flash(errMsg(e));
        break;
      }
    }
    setBusy(false);
  };
  if (p.stockCount === null) return <span className="ad-strong">∞</span>;
  return (
    <span className="ad-inline-stock" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => change(-1)} disabled={busy || (p.stockCount ?? 0) <= 0} aria-label={`One less ${p.name}`}>
        −
      </button>
      <b>{p.stockCount}</b>
      <button type="button" onClick={() => change(1)} disabled={busy} aria-label={`One more ${p.name}`}>
        +
      </button>
    </span>
  );
}
