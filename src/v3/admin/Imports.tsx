import { PRODUCT_TYPES_LIST } from "../productTypes";
import { ProductTypeOptions } from "../ProductTypeOptions";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { inUse } from "./inUse";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import { buildTree, indentLabel } from "../categoryTree";
import { adminPhoto } from "../photo";
import { conditionsFrom } from "../productConditions";
import type { PhotoSide, ShopCategory } from "../types";
import { ConditionFields } from "./ConditionFields";
import { DraftPhotos, type CleanFrom } from "./DraftPhotos";
import { shopPhotoSide } from "./photoSize";
import { defaultPicks, type OfferedPhoto, type PhotoPick } from "./photoPicks";
import { useBackgrounds, type Background } from "./photoBackgrounds";
import { ListingUploads } from "./ListingUploads";
import { preparePhoto } from "./preparePhoto";
import { priceFromTag } from "./priceTag";
import { SeriesSelect } from "./SeriesSelect";
import { findSeries, similarSeries, useSeriesList } from "./seriesList";
import type { Ctx } from "./Screens";
import { shopDate } from "./shopTime";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

type Status = "draft" | "added" | "rejected";

/** About how long adding a draft to the shop takes, in seconds: the progress estimate is 63% at this, 86% at twice this (capped at 95%). */
const ADD_SECONDS = 20;
/** A draft that was added or rejected: the server sends one line of it, not its photos or details. */
interface Handled {
  id: string;
  status: "added" | "rejected";
  title: string;
  productId: string | null;
  rejectReason: string | null;
  createdAt: string;
}
interface Draft {
  id: string;
  status: "draft";
  title: string;
  description: string | null;
  category: string | null;
  series: string | null;
  /** The shop category the draft names; when it fits none of them, the new one Gleamshelf suggests and the category it would go under (null: top level). */
  categoryId?: string | null;
  suggestedCategory?: { name: string; parentId: string | null } | null;
  imageUrl: string | null;
  cutoutUrl?: string | null;
  photos?: OfferedPhoto[];
  matches?: ProductMatch[];
  receivedAt?: string;
  /** Only what this page reads: a field added here must also leave the server's list of what it does not send (imports.service.ts). */
  details: {
    official?: { imageUrl: string; pageUrl: string; site: string } | null;
    market?: Market | null;
    flags?: string[];
    unsupported?: string[];
    sources?: string[];
    lookup?: { state: string; read: string | null; detail: string } | null;
    /** How sure Gleamshelf's cut-out is (0-1) and how much of the product is still as photographed (0-1). */
    quality?: { cutout: number; cutoutReasons: string[]; original: number } | null;
    /** Gleamshelf's listing health: a score out of 100 and the top fixes. */
    health?: { score: number; level: "good" | "fair" | "poor"; fixes: string[] } | null;
    /** The maker and product line read off the box or a product page (none when Gleamshelf could not tell: nothing is guessed). */
    maker?: string | null;
    line?: string | null;
    /** What kind of product it is ("Prize Figure", "Plush"), worked out by Gleamshelf; none when it could not tell. */
    productType?: string | null;
    /** The item's condition and its box's: the shop's own value ("new"), or Gleamshelf's word when the shop has none for it ("Minor wear"). */
    condition?: string | null;
    boxCondition?: string | null;
    /** The photo size chosen when its photo was sent; none: the shop's setting. */
    photoSide?: PhotoSide;
    /** What the main photo shows, in words, for screen readers and search engines: made by Gleamshelf from the title and series (none: not sent). */
    altText?: string | null;
    /** Where the clean photo came from: drawn by Gleamshelf's model, the maker's own photo, a shop's photo, your box photo or a base photo (null: not said). */
    cleanFrom?: CleanFrom | null;
  };
}
interface ProductMatch {
  id: string;
  name: string;
  stockCount: number | null;
  imageUrl: string | null;
  hidden: boolean;
  score: number;
}
interface MarketListing {
  title: string;
  url: string;
  site: string;
  price: number;
  currency: "CAD" | "USD";
  cad: number;
  condition: "new" | "used" | null;
  canadian: boolean;
}
interface Market {
  low: number;
  median: number;
  high: number;
  count: number;
  canadian: number;
  rate: number;
  rateIsEstimate: boolean;
  note: string | null;
  listings: MarketListing[];
}
const cad = (n: number) => `$${n.toFixed(2)}`;
const LABEL: Record<Status, string> = { draft: "To review", added: "Added", rejected: "Rejected" };

/**
 * Drafts sent by Gleamshelf, the photo studio app (it cuts out, cleans and describes a product photo on the shop's own computer). Gleamshelf never
 * guesses a price or stock: a person types them here (or checks the price it read from the shop's own tag on the box), then adds the product (the
 * same add as Products) or rejects the draft.
 */
export function ImportsScreen({ ctx }: { ctx: Ctx }) {
  const [status, setStatus] = useState<Status>("draft");
  const [drafts, setDrafts] = useState<(Draft | Handled)[]>([]);
  const [counts, setCounts] = useState<Record<Status, number>>({ draft: 0, added: 0, rejected: 0 });
  const [loaded, setLoaded] = useState(false);
  const [upload, setUpload] = useState(false);
  const series = useSeriesList();
  const backgrounds = useBackgrounds();
  // drafts being added to the shop right now stay on screen, where they were: the server marks a draft "added" as soon as it starts, so the
  // 10-second look below dropped its card mid-add and brought it back a while later if the add failed (owner, 2026-11-20)
  const working = useRef(new Set<string>());

  const load = useCallback(
    async (quiet = false) => {
      try {
        const r = await api<{ imports: (Draft | Handled)[]; counts: Record<Status, number> }>(`/admin/imports?status=${status}`);
        setDrafts((before) => {
          const list = [...r.imports];
          before.forEach((d, i) => {
            if (working.current.has(d.id) && !list.some((x) => x.id === d.id)) list.splice(Math.min(i, list.length), 0, d);
          });
          return list;
        });
        setCounts(r.counts);
      } catch (e) {
        if (!quiet) ctx.flash(errMsg(e));
      } finally {
        setLoaded(true);
      }
    },
    [status], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load();
  }, [load]);
  // Drafts the app sends while this page is open show up by themselves, without asking for the list again and again: the page waits at the
  // server for news (GET /admin/imports/changes answers when a draft arrives, is added, rejected or edited, and reads nothing from the
  // database while it waits) and reloads the list only then, and on coming back to the page. Asking for the whole list every 10 seconds in
  // every open tab ran the shop's database over its free monthly egress in two days (2026-11-20). A hidden tab waits for nothing.
  // A card keeps what was typed into it (its key only changes when the app sends that photo again).
  useEffect(() => {
    let stopped = false;
    let since = "";
    const pause = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
    void (async () => {
      while (!stopped) {
        if (document.visibilityState !== "visible") {
          await pause(5_000);
          continue;
        }
        try {
          const r = await api<{ version: number }>(`/admin/imports/changes?since=${since}&seconds=200`, { unwatched: true });
          if (stopped) return;
          if (since && String(r.version) !== since) void load(true);
          since = String(r.version);
        } catch {
          await pause(30_000); // an older server or no connection: try again in a while
        }
      }
    })();
    const back = () => {
      if (inUse()) void load(true);
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [load]);

  return (
    <>
      <div className="ad-toolbar">
        <div className="ad-muted ad-sm" style={{ flex: "1 1 320px" }}>
          Product drafts from <b>Gleamshelf</b>: a cleaned photo, a title, description, category and series, written on the shop's own
          computer from what is printed on the box and what the web says about it. Check each against the box,{" "}
          <b>type the price and stock</b>, then add it.
        </div>
        <button type="button" className="sh-btn ad-btn-sm" onClick={() => setUpload((v) => !v)}>
          {upload ? "Hide" : "Make drafts from photos"}
        </button>
        <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => ctx.go("Gleamshelf")}>
          Gleamshelf connection
        </button>
      </div>
      {upload && (
        <ListingUploads
          ctx={ctx}
          onChanged={() => {
            void load();
          }}
        />
      )}

      <div className="ad-chips" role="group" aria-label="Drafts">
        {(Object.keys(LABEL) as Status[]).map((s) => (
          <button key={s} type="button" className={`sh-chip ${status === s ? "is-active" : ""}`} onClick={() => setStatus(s)}>
            {LABEL[s]} · {counts[s]}
          </button>
        ))}
      </div>

      {!loaded && (
        <div className="ad-card">
          <div className="ad-empty">Loading…</div>
        </div>
      )}
      {loaded && drafts.length === 0 && (
        <section className="ad-card">
          <div className="ad-empty">
            {status === "draft"
              ? "Nothing to review. Drafts appear here when the Gleamshelf app sends them."
              : `No ${LABEL[status].toLowerCase()} drafts.`}
          </div>
        </section>
      )}
      <div className="ad-imports">
        {drafts.map((d) =>
          d.status === "draft" ? (
            // a draft the app sent again (same photo) is a new draft: its card starts over rather than keeping the old one's title and category
            <DraftCard
              key={`${d.id}:${d.receivedAt ?? ""}`}
              draft={d}
              series={series.list}
              shopBackground={backgrounds.shop}
              ctx={ctx}
              onDone={() => {
                void load();
                series.reload();
              }}
              onWorking={(on) => (on ? working.current.add(d.id) : working.current.delete(d.id))}
              onEdited={(next) =>
                setDrafts((list) => list.map((x) => (x.id === next.id && x.status === "draft" ? { ...x, ...next, matches: x.matches } : x)))
              }
            />
          ) : (
            <DoneCard key={d.id} draft={d} />
          ),
        )}
      </div>
    </>
  );
}

/**
 * What this product asks for in North America, read from real listings (Canada first, US prices converted to CAD): a range and the links behind it. Asking prices, not sold prices,
 * and never a price to use blindly: "Use" appears only when at least three listings agree, and it only fills the price box for the person to check.
 */
function MarketPrice({ market, onUse }: { market: Market; onUse: (price: string) => void }) {
  const enough = market.count >= 3;
  return (
    <div className="ad-imports__market">
      <div>
        <b>North American market price</b>: {cad(market.low)}
        {market.high !== market.low ? ` – ${cad(market.high)}` : ""} CAD
        <span className="ad-muted">
          {" "}
          · {enough ? `typically ${cad(market.median)}` : "too few to suggest a price"} · {market.count} listing
          {market.count === 1 ? "" : "s"}
          {market.canadian ? `, ${market.canadian} Canadian` : ""}
        </span>
        {enough && (
          <button type="button" className="sh-chip" onClick={() => onUse(market.median.toFixed(2))}>
            Use {cad(market.median)}
          </button>
        )}
      </div>
      {market.note && <div className="ad-muted ad-sm">{market.note}</div>}
      <details className="ad-sm">
        <summary>
          See the listings (asking prices
          {market.rate ? `, US dollars at ${market.rate.toFixed(2)}${market.rateIsEstimate ? ", an estimate" : ""}` : ""})
        </summary>
        <ul>
          {market.listings.map((l) => (
            <li key={l.url}>
              <a href={l.url} target="_blank" rel="noreferrer">
                {l.site}
              </a>{" "}
              {l.currency === "USD" ? `US$${l.price.toFixed(2)} ≈ ${cad(l.cad)}` : cad(l.cad)}
              {l.condition === "used" ? " · used" : ""}
              {l.canadian ? " · Canada" : ""} <span className="ad-muted">{l.title}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Evidence({ d }: { d: Draft }) {
  const lookup = d.details.lookup;
  const flags = d.details.flags ?? [];
  const sources = d.details.sources ?? [];
  const quality = d.details.quality;
  const health = d.details.health;
  return (
    <div className="ad-imports__evidence">
      {(health || quality) && (
        <div className={`ad-imports__health is-${health?.level ?? "fair"}`}>
          {health && (
            <span className="ad-imports__score" title="Listing health from Gleamshelf: title, description, category, picture and checks">
              {health.score}
            </span>
          )}
          <span>
            {health && <b>{health.level === "good" ? "Ready to list" : health.level === "fair" ? "A few things to fix" : "Needs work"}</b>}
            {quality && (
              <span className="ad-muted ad-sm">
                {health ? " · " : ""}
                <span title={quality.cutoutReasons.join("; ") || "Nothing doubtful seen"}>
                  cut-out {Math.round(quality.cutout * 100)}% sure
                </span>
                {" · "}
                <span title="Share of the product that is still the photo's own detail; colour and light changes do not count">
                  {Math.round(quality.original * 100)}% as photographed
                </span>
              </span>
            )}
          </span>
          {health && health.fixes.length > 0 && (
            <ol className="ad-sm">
              {health.fixes.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ol>
          )}
        </div>
      )}
      {lookup && (
        <div className={`ad-imports__found is-${lookup.state}`}>
          <b>{lookup.state === "found" ? "✓ Product found online" : lookup.state === "off" ? "Web lookup off" : "✗ Not found online"}</b>
          {lookup.read && <span> · read as {lookup.read}</span>}
        </div>
      )}
      {flags.length > 0 && (
        <ul className="ad-imports__flags">
          {flags.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
      {(d.details.unsupported?.length ?? 0) > 0 && (
        <div className="ad-muted ad-sm">Not found, add by hand: {d.details.unsupported!.join("; ")}</div>
      )}
      {sources.length > 0 && (
        <div className="ad-muted ad-sm">
          Facts from:{" "}
          {sources.slice(0, 4).map((u, i) => {
            let host = u;
            try {
              host = new URL(u).hostname.replace(/^www\./, "");
            } catch {
              /* keep */
            }
            return (
              <span key={u}>
                {i > 0 && ", "}
                <a href={u} target="_blank" rel="noreferrer">
                  {host}
                </a>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Shown when the draft has no category: Gleamshelf found none of the shop's that fits and suggests a new one (its name and where it would go, both
 * editable), or it suggested nothing and a person chooses. Creating it adds it to the shop's tree (Admin → Categories) and files the draft under it.
 */
function NewCategory({
  suggested,
  tree,
  ctx,
  onCreated,
  busy,
}: {
  suggested: Draft["suggestedCategory"] | null;
  tree: ReturnType<typeof buildTree>;
  ctx: Ctx;
  onCreated: (id: string) => void;
  busy: boolean;
}) {
  const [name, setName] = useState(suggested?.name ?? "");
  const [parentId, setParentId] = useState(suggested?.parentId && tree.byId.has(suggested.parentId) ? suggested.parentId : "");
  const [saving, setSaving] = useState(false);
  const create = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const r = await api<{ category: ShopCategory }>("/admin/categories", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), parentId: parentId || null }),
      });
      const list = await api<{ categories: ShopCategory[] }>("/admin/categories");
      ctx.setData((d) => ({ ...d, categories: list.categories }));
      onCreated(r.category.id);
      ctx.flash(`Category “${[...tree.path(parentId || null), name.trim()].join(" › ")}” created`);
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setSaving(false);
    }
  };
  if (!suggested)
    return (
      <div className="ad-muted ad-sm">
        No category chosen: it will be uncategorised on the website. Choose one above, or create one in Categories.
      </div>
    );
  return (
    <div className="ad-imports__newcat" role="status">
      <b>Doesn't fit any of your categories.</b> Gleamshelf suggests a new one:
      <div className="ad-imports__newcat-row">
        <input className="sh-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="New category name" />
        <select className="sh-input" value={parentId} onChange={(e) => setParentId(e.target.value)} aria-label="Put the new category under">
          <option value="">At the top level</option>
          {tree.flat.map((n) => (
            <option key={n.id} value={n.id}>
              Under {tree.path(n.id).join(" › ")}
            </option>
          ))}
        </select>
        <button type="button" className="sh-btn ad-btn-sm" onClick={() => void create()} disabled={saving || busy || !name.trim()}>
          {saving ? "Creating…" : "Create and use it"}
        </button>
      </div>
    </div>
  );
}

/** The start of Gleamshelf's note when a window box had no maker's photos (gleamshelf polish.ts NO_MAKER_PHOTOS). */
const NO_MAKER_PHOTOS = "No maker’s photos were found";
const MAX_BASE_PHOTOS = 4;

/**
 * A window box whose maker's photos were not found got its box front, cleaned, as the clean photo. A person can add base photos of the figure out
 * of its box (from anywhere: a shop listing, a photo of their own) and the photo computer makes the draft again from them; the draft is replaced
 * when it comes back.
 */
function TryAgainWithBasePhotos({ draftId, ctx }: { draftId: string; ctx: Ctx }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const pick = async (list: FileList | null) => {
    if (!list) return;
    setBusy(true);
    const ready: File[] = [];
    for (const f of [...list].slice(0, MAX_BASE_PHOTOS)) {
      const p = await preparePhoto(f);
      if (p) ready.push(p);
    }
    if (ready.length < Math.min(list.length, MAX_BASE_PHOTOS)) ctx.flash("Some photos could not be read and were left out.");
    setFiles(ready);
    setBusy(false);
  };
  const send = async () => {
    setBusy(true);
    try {
      const form = new FormData();
      for (const f of files) form.append("photos", f, f.name);
      await api(`/admin/listing-jobs/drafts/${draftId}`, { method: "POST", body: form });
      setSent(true);
      ctx.flash("Sent to the photo computer: this draft is replaced when it comes back.");
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  if (sent) return <div className="ad-imports__retry ad-muted ad-sm">Being made again with your base photos…</div>;
  return (
    <div className="ad-imports__retry">
      <b>No maker’s photos were found</b>, so the clean photo is the box front. Add up to {MAX_BASE_PHOTOS} photos of the figure out of its
      box (the first is used, sharpened when small) and try again:
      <div className="ad-imports__row">
        <input type="file" accept="image/*,.heic,.heif" multiple disabled={busy} onChange={(e) => void pick(e.target.files)} />
        <button type="button" className="sh-btn ad-btn-sm" disabled={busy || !files.length} onClick={() => void send()}>
          Try again with {files.length || ""} base photo{files.length === 1 ? "" : "s"}
        </button>
      </div>
    </div>
  );
}

function DraftCard({
  draft,
  series,
  shopBackground,
  ctx,
  onDone,
  onWorking,
  onEdited,
}: {
  draft: Draft;
  series: ReturnType<typeof useSeriesList>["list"];
  shopBackground: Background | null;
  ctx: Ctx;
  onDone: () => void;
  /** The card is adding its draft to the shop (true) or has finished (false): the list keeps it on screen meanwhile. */
  onWorking: (on: boolean) => void;
  onEdited: (draft: Draft) => void;
}) {
  const [title, setTitle] = useState(draft.title);
  const [description, setDescription] = useState(draft.description ?? "");
  const sentAlt = draft.details.altText ?? null;
  const [altText, setAltText] = useState(sentAlt ?? "");
  // Gleamshelf made the alt text from the title: a corrected title leaves the old words in it
  const altIsOld = !!altText.trim() && altText === sentAlt && title.trim() !== draft.title.trim();
  const tree = useMemo(() => buildTree(ctx.data.categories as ShopCategory[]), [ctx.data.categories]);
  const [categoryId, setCategoryId] = useState(draft.categoryId ?? "");
  const [seriesName, setSeriesName] = useState(draft.series ?? "");
  // filled in only where staff see the two fields: a condition nobody could look at is never added (search engines are told a stored one)
  const saysCondition = isOn("productCondition");
  const [conditions, setConditions] = useState(() => conditionsFrom(saysCondition ? draft.details : {}));
  const [maker, setMaker] = useState(draft.details.maker ?? "");
  const [line, setLine] = useState(draft.details.line ?? "");
  const [productType, setProductType] = useState(draft.details.productType ?? "");
  const tagPrice = priceFromTag(draft.details.lookup?.detail);
  const [price, setPrice] = useState(tagPrice ?? "");
  // one in stock and on the website straight away: the shop adds what it has in hand (tick "Keep off the website" to check it first)
  const [stock, setStock] = useState("1");
  const [hidden, setHidden] = useState(false);
  const official = draft.details.official ?? null;
  // every photo the draft offers (an older draft: its own photo and the official one), and where each goes; the official one is never used without a click
  const offered: OfferedPhoto[] = draft.photos?.length
    ? draft.photos
    : (
        [
          draft.imageUrl ? { key: "studio", url: draft.imageUrl } : null,
          official ? { key: "official", url: official.imageUrl } : null,
        ] as (OfferedPhoto | null)[]
      ).filter((p): p is OfferedPhoto => !!p);
  const [picks, setPicks] = useState<PhotoPick[] | null>(null);
  const currentPicks = picks ?? defaultPicks(offered);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  const cents = Math.round(Number(price) * 100);
  const stockNum = stock.trim() === "" ? null : Number(stock);
  const errors: Record<string, string> = {};
  if (!title.trim()) errors.title = "Required";
  if (!price || !Number.isFinite(cents) || cents <= 0) errors.price = "Enter a price";
  if (stockNum !== null && (!Number.isInteger(stockNum) || stockNum < 0)) errors.stock = "Whole number";
  if (!currentPicks.some((p) => p.square && p.website)) errors.photos = "Pick at least one photo for the website";

  // adding takes 15-60 seconds (the photos are saved, the product is made in Square, its stock checked) in one request that says nothing until
  // it ends: the card shows it is working, how far along it is likely to be, and if it fails, why, keeping the draft for the admin to decide
  const [progress, setProgress] = useState<{ pct: number; step: string; secs: number } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const add = async () => {
    setTouched(true);
    if (Object.keys(errors).length) return;
    setBusy(true);
    setFailure(null);
    onWorking(true);
    const started = Date.now();
    const tick = () => {
      const secs = (Date.now() - started) / 1000;
      // an estimate from how long adds take (most within 30 s): it slows as it goes and never reaches 100 before the shop answers
      const pct = Math.min(95, 100 * (1 - Math.exp(-secs / ADD_SECONDS)));
      const step = pct < 35 ? "Saving the photos" : pct < 75 ? "Making the product in Square" : "Checking the stock and the website";
      setProgress({ pct, step, secs: Math.floor(secs) });
    };
    tick();
    const timer = window.setInterval(tick, 250);
    try {
      await api(`/admin/imports/${draft.id}/add`, {
        method: "POST",
        body: JSON.stringify({
          // the website category, and a Square category of the same name so the till files it the same way
          name: title.trim(),
          description: description.trim() || null,
          ...(sentAlt === null ? {} : { altText: altText.trim() || null }),
          categoryId: categoryId || null,
          category: tree.byId.get(categoryId)?.name ?? null,
          series: seriesName.trim() || null,
          manufacturer: maker.trim() || null,
          productLine: line.trim() || null,
          productType: productType.trim() || null,
          condition: conditions.condition || null,
          boxCondition: conditions.boxCondition || null,
          priceCents: cents,
          stockCount: stockNum,
          hidden,
          imageUrls: [],
          photos: currentPicks.filter((p) => p.square || p.ebay),
        }),
      });
      window.clearInterval(timer);
      setProgress({ pct: 100, step: "Added to the shop", secs: Math.floor((Date.now() - started) / 1000) });
      ctx.flash(`${title.trim()} added${hidden ? " (hidden from the website)" : ""}`);
      // a moment to see it done before the card goes
      await new Promise((r) => window.setTimeout(r, 1200));
      onWorking(false);
      ctx.reload();
      onDone();
    } catch (e) {
      window.clearInterval(timer);
      setProgress(null);
      setFailure(errMsg(e));
      onWorking(false);
      setBusy(false);
    }
  };
  const restock = async (m: ProductMatch) => {
    setTouched(true);
    if (stockNum === null || stockNum < 1 || errors.stock) {
      ctx.flash("Type how many you have in “In stock” first");
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ stockCount: number }>(`/admin/imports/${draft.id}/restock`, {
        method: "POST",
        body: JSON.stringify({ productId: m.id, quantity: stockNum }),
      });
      ctx.flash(`Added ${stockNum} to ${m.name} (now ${r.stockCount} in stock)`);
      ctx.reload();
      onDone();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  // Reject asks for a reason on the card: window.prompt is blocked in some browsers ("prompt() is not supported"), so Reject did nothing (2026-11-20)
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const reject = async () => {
    setBusy(true);
    try {
      await api(`/admin/imports/${draft.id}/reject`, { method: "POST", body: JSON.stringify({ reason: reason.trim() || null }) });
      setRejecting(false);
      onDone();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const shown = (k: string) => (touched ? errors[k] : undefined);
  return (
    <section className="ad-card ad-imports__card" id={`draft-${draft.id}`}>
      <div className="ad-imports__photo">
        {offered.length ? (
          <DraftPhotos
            draftId={draft.id}
            // without Square the draft becomes a product of our database only
            shopSide={ctx.data.readiness?.appAndLocationConnected ? (draft.details.photoSide ?? shopPhotoSide(ctx.data.settings)) : null}
            onEdited={(d) => onEdited(d as Draft)}
            offered={offered}
            picks={currentPicks}
            onPicks={setPicks}
            shopBackground={shopBackground}
            official={official ? { pageUrl: official.pageUrl, site: official.site } : null}
            cleanFrom={draft.details.cleanFrom ?? null}
            title={draft.title}
            busy={busy}
          />
        ) : (
          <div className="ad-empty">No photo</div>
        )}
        {shown("photos") && (
          <span className="ad-error" role="alert">
            {errors.photos}
          </span>
        )}
      </div>
      <div className="ad-imports__form">
        <label className={`ad-field ${shown("title") ? "has-error" : ""}`}>
          <span className="ad-field__top">Title {shown("title") && <small>{errors.title}</small>}</span>
          <input className="sh-input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="ad-field">
          <span className="ad-field__top">Description</span>
          <textarea className="sh-input" rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {sentAlt !== null && (
          <label className="ad-field">
            <span className="ad-field__top">
              Alt text <small className="ad-muted">the main photo in words, for screen readers</small>
            </span>
            <input className="sh-input" value={altText} maxLength={125} onChange={(e) => setAltText(e.target.value)} />
          </label>
        )}
        {altIsOld && (
          <div className="ad-muted ad-sm" role="status">
            The alt text was written from the title before you changed it. Check that it still fits.
          </div>
        )}
        <div className="ad-imports__row">
          <label className="ad-field">
            <span className="ad-field__top">Category</span>
            <select className="sh-input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">No category</option>
              {tree.flat.map((n) => (
                <option key={n.id} value={n.id}>
                  {indentLabel(n)}
                </option>
              ))}
            </select>
          </label>
          <SeriesSelect value={seriesName} onChange={setSeriesName} list={series} />
        </div>
        <div className="ad-imports__row">
          <label className="ad-field">
            <span className="ad-field__top">
              Maker <small className="ad-muted">not the licensor</small>
            </span>
            <input
              className="sh-input"
              value={maker}
              maxLength={120}
              placeholder="e.g. Banpresto"
              onChange={(e) => setMaker(e.target.value)}
            />
          </label>
          <label className="ad-field">
            <span className="ad-field__top">Product line</span>
            <input
              className="sh-input"
              value={line}
              maxLength={120}
              placeholder="e.g. Relax Time"
              onChange={(e) => setLine(e.target.value)}
            />
          </label>
          <label className="ad-field">
            <span className="ad-field__top">Product type (Gleamshelf fills it in; change it if it is wrong)</span>
            <input
              className="sh-input"
              value={productType}
              maxLength={60}
              list={PRODUCT_TYPES_LIST}
              placeholder="e.g. Prize Figure"
              onChange={(e) => setProductType(e.target.value)}
            />
            <ProductTypeOptions />
          </label>
        </div>
        {saysCondition && (
          <div className="ad-imports__row">
            <ConditionFields {...conditions} said={draft.details} onChange={(picked) => setConditions((c) => ({ ...c, ...picked }))} />
          </div>
        )}
        {!categoryId && (
          <NewCategory
            key={draft.suggestedCategory?.name ?? ""}
            suggested={draft.suggestedCategory ?? null}
            tree={tree}
            ctx={ctx}
            onCreated={setCategoryId}
            busy={busy}
          />
        )}
        {seriesName.trim() && !findSeries(seriesName, series) && (
          <div className="ad-imports__newseries" role="status">
            <b>New series: “{seriesName.trim()}”</b> is not in your series list, so adding this product will create it.
            {similarSeries(seriesName, series).length > 0 && (
              <span>
                {" "}
                Is it the same as{" "}
                <span className="ad-imports__similar">
                  {similarSeries(seriesName, series).map((s) => (
                    <button key={s.id} type="button" className="sh-chip" onClick={() => setSeriesName(s.name)}>
                      Use “{s.name}”
                    </button>
                  ))}
                </span>
              </span>
            )}
          </div>
        )}
        {(draft.matches?.length ?? 0) > 0 && (
          <div className="ad-imports__dupes" role="status">
            <b>Already in the shop?</b> This looks like a product you already list. If it is the same item, add these to its stock instead
            of making a second listing.
            {draft.matches!.map((m) => (
              <div key={m.id} className="ad-imports__dupe">
                {m.imageUrl ? <img {...adminPhoto(m.imageUrl, 88)} alt="" /> : <span className="ad-imports__dupe-noimg" />}
                <span className="ad-imports__dupe-name">
                  {m.name}
                  <small className="ad-muted">
                    {" "}
                    · {m.stockCount ?? 0} in stock{m.hidden ? " · hidden" : ""}
                  </small>
                </span>
                <button type="button" className="sh-btn ad-btn-sm" disabled={busy} onClick={() => restock(m)}>
                  Add {stockNum && stockNum > 0 ? stockNum : ""} to its stock
                </button>
              </div>
            ))}
          </div>
        )}
        <Evidence d={draft} />
        {(draft.details.flags ?? []).some((f) => f.startsWith(NO_MAKER_PHOTOS)) && <TryAgainWithBasePhotos draftId={draft.id} ctx={ctx} />}
        {draft.details.market && <MarketPrice market={draft.details.market} onUse={setPrice} />}
        <div className="ad-imports__row ad-imports__buy">
          <label className={`ad-field ${shown("price") ? "has-error" : ""}`}>
            <span className="ad-field__top">Price (CAD) {shown("price") && <small>{errors.price}</small>}</span>
            <input
              className="sh-input"
              inputMode="decimal"
              placeholder="e.g. 45.00"
              value={price}
              aria-describedby={tagPrice ? `price-tag-${draft.id}` : undefined}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
          {tagPrice && (
            <span id={`price-tag-${draft.id}`} className="ad-imports__tagprice ad-muted ad-sm">
              ${tagPrice} was read from the price tag on the box. Check it against the tag.
            </span>
          )}
          <label className={`ad-field ${shown("stock") ? "has-error" : ""}`}>
            <span className="ad-field__top">In stock {shown("stock") && <small>{errors.stock}</small>}</span>
            <input className="sh-input" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} />
          </label>
          <label className="ad-check">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Keep off the website until I check it
          </label>
        </div>
        {progress && (
          <div className="ad-imports__progress" role="status" aria-live="polite">
            <div className="ad-imports__progress-top">
              <b>{progress.pct >= 100 ? "Added to the shop ✓" : `Adding to the shop… ${Math.round(progress.pct)}%`}</b>
              <span className="ad-muted ad-sm">
                {progress.step} · {progress.secs} s
              </span>
            </div>
            <div className="ad-imports__bar" aria-hidden>
              <span style={{ width: `${progress.pct}%` }} />
            </div>
          </div>
        )}
        {failure && (
          <div className="ad-imports__failure" role="alert">
            <b>Not added: {failure}</b>
            <span className="ad-sm">The draft is still here. Fix what the message says and press Add to the shop again, or reject it.</span>
            <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => setFailure(null)}>
              Dismiss
            </button>
          </div>
        )}
        <div className="ad-imports__actions">
          <button type="button" className="sh-btn ad-add-btn" onClick={add} disabled={busy}>
            {progress ? (progress.pct >= 100 ? "Added ✓" : `Adding… ${Math.round(progress.pct)}%`) : busy ? "Working…" : "Add to the shop"}
          </button>
          {rejecting ? (
            <>
              <input
                className="sh-input"
                placeholder="Why reject it? (optional)"
                value={reason}
                autoFocus
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void reject();
                  if (e.key === "Escape") setRejecting(false);
                }}
              />
              <button type="button" className="sh-btn ad-btn-sm" onClick={() => void reject()} disabled={busy}>
                Confirm reject
              </button>
              <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => setRejecting(false)} disabled={busy}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => setRejecting(true)} disabled={busy}>
              Reject
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

function DoneCard({ draft }: { draft: Handled }) {
  return (
    <section className="ad-card ad-imports__card ad-imports__card--done">
      <div className="ad-imports__form">
        <b>{draft.title}</b>
        <div className="ad-muted ad-sm">
          {draft.status === "added" ? "Added to the shop" : `Rejected${draft.rejectReason ? `: ${draft.rejectReason}` : ""}`} ·{" "}
          {shopDate(draft.createdAt)}
          {draft.status === "added" && draft.productId && (
            <>
              {" · "}
              <a href={`/product/${encodeURIComponent(draft.productId)}`} target="_blank" rel="noreferrer">
                View in the store ↗
              </a>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
