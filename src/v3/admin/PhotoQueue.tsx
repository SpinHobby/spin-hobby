import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useEscape } from "../hooks";
import { adminPhoto } from "../photo";
import { BackgroundPreview, BackgroundsLibrary } from "./Backgrounds";
import { ProductBackgroundsPanel } from "./ProductBackgrounds";
import { useBackgrounds, type Background } from "./photoBackgrounds";
import { CleanPolishOptions } from "./CleanPolishOptions";
import { useCleanPolish } from "./cleanPolish";
import { JobProgress } from "./JobProgress";
import { MissingTransparent } from "./MissingTransparent";
import { PhotoViewer } from "./PhotoViewer";
import type { Ctx } from "./Screens";
import { SkippedProducts, type SkippedProduct } from "./SkippedProducts";
import { MISSING_KEY } from "./transparentCandidates";
import { useJobNews } from "./useJobNews";
import { SHOP_TIME_LABEL, formatShopTime } from "../../shopTime.js";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

type JobStatus = "queued" | "running" | "done" | "failed" | "applied" | "rejected" | "cancelled";
interface Options {
  mode: "product" | "character";
  stickers: boolean;
  enlarge: boolean;
  look: boolean;
  clean?: boolean;
}
interface Batch {
  id: string;
  createdAt: string;
  scope: "main" | "all";
  options: Options;
  counts: Record<JobStatus, number>;
}
interface Worker {
  id: string;
  label: string;
  lastSeen: string | null;
  online: boolean;
  canImprovePhotos: boolean;
  working: number;
}
interface Job {
  id: string;
  productId: string;
  productName: string;
  status: JobStatus;
  before: string;
  after: string | null;
  cutout: string | null;
  flags: string[];
  notes: string[];
  seconds: number | null;
  error: string | null;
  progress: number | null;
  step: string | null;
  startedAt: string | null;
}

const sum = (c: Record<JobStatus, number>) => Object.values(c).reduce((a, b) => a + b, 0);
const ago = (iso: string | null) => {
  if (!iso) return "never";
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  return min < 1
    ? "just now"
    : min < 60
      ? `${min} min ago`
      : min < 1440
        ? `${Math.floor(min / 60)} h ago`
        : `${Math.floor(min / 1440)} days ago`;
};
const when = (iso: string) =>
  `${formatShopTime(iso, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ${SHOP_TIME_LABEL}`;

/**
 * "Improve photos": sends the photos of the selected products to the photo computer (the Gleamshelf app on the shop's own computer), which cleans them up at the best
 * quality, usually overnight. Nothing on the website changes until each result has been looked at (Photos screen).
 */
export function ImprovePhotosDialog({ productIds, ctx, onClose }: { productIds: string[]; ctx: Ctx; onClose: () => void }) {
  const [stickers, setStickers] = useState(true);
  const [enlarge, setEnlarge] = useState(true);
  const [look, setLook] = useState(true);
  // on by default: drawn by the photo computer (Clean product photo); a printed box keeps its art, a window box becomes the figure alone
  const [clean, setClean] = useState(true);
  const [polish, setPolish] = useCleanPolish();
  const [scope, setScope] = useState<"main" | "all">("main");
  const [mode, setMode] = useState<"product" | "character">("product");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ queued: number; alreadyQueued: number; skipped: SkippedProduct[] } | null>(null);
  useEscape(onClose);
  const queryClient = useQueryClient();

  const send = async () => {
    setBusy(true);
    try {
      setDone(
        await api("/admin/photo-batches", {
          method: "POST",
          body: JSON.stringify({ productIds, scope, options: { mode, stickers, enlarge, look, clean, polish } }),
        }),
      );
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(false);
      // "Go to Photos" opens the list of older photos, which must not still offer the ones just sent
      void queryClient.invalidateQueries({ queryKey: MISSING_KEY });
    }
  };

  return (
    <>
      <div className="sh-overlay" onClick={onClose} />
      <aside className="sh-drawer ad-photoq-dialog" role="dialog" aria-modal="true" aria-label="Improve photos">
        <div className="sh-drawer__head">
          <span>Improve photos</span>
          <button type="button" className="sh-icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="sh-drawer__body ad-photoq">
          {done ? (
            <>
              <p className="ad-photoq__big">
                {done.queued > 0
                  ? `${done.queued} photo${done.queued === 1 ? "" : "s"} sent to the photo computer.`
                  : "Nothing new was sent."}
              </p>
              <p className="ad-muted">
                {done.queued > 0 &&
                  "They are done one by one, usually overnight. Open the Photos screen to see how far it has got and to check each result. Nothing on the website changes until you say yes."}
                {done.alreadyQueued > 0 &&
                  ` ${done.alreadyQueued} photo${done.alreadyQueued === 1 ? " was" : "s were"} already waiting, so ${done.alreadyQueued === 1 ? "it was" : "they were"} left as it is.`}
              </p>
              <SkippedProducts skipped={done.skipped} />
              <div className="ad-imports__actions">
                <button
                  type="button"
                  className="sh-btn"
                  onClick={() => {
                    onClose();
                    ctx.go("Photos");
                  }}
                >
                  Go to Photos
                </button>
                <button type="button" className="sh-btn sh-btn--ghost" onClick={onClose}>
                  Close
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                <b>
                  {productIds.length} product{productIds.length === 1 ? "" : "s"}
                </b>{" "}
                selected. Their photos are cleaned up on the photo computer:{" "}
                {clean
                  ? "each becomes a clean product photo (a printed box keeps its art around the character; a window box becomes the figure alone)."
                  : "the background is removed, and the product is saved transparent so it shows on your shop background."}
              </p>
              <p className="ad-muted ad-sm">
                Nothing on the website changes until you have looked at each new photo and said yes. The old photo is always kept.
              </p>

              <div className="ad-label">Which photos</div>
              <label className="ad-check">
                <input type="radio" name="scope" checked={scope === "main"} onChange={() => setScope("main")} /> The main photo of each
                product
              </label>
              <label className="ad-check">
                <input type="radio" name="scope" checked={scope === "all"} onChange={() => setScope("all")} /> Every photo of each product
              </label>

              <div className="ad-label">How</div>
              <label className="ad-check ad-check--lead">
                <input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} />{" "}
                <b>Polish into a clean product photo</b>{" "}
                <small className="ad-muted">
                  (no price stickers or box edges; drawn by AI, so check each against the real figure. If the photo computer cannot make
                  one, the usual clean-up below is done)
                </small>
              </label>
              {clean && <CleanPolishOptions polish={polish} onChange={setPolish} name="queue" />}

              {/* the clean photo has no cut-out and does its own clean-up: these are for the usual photo (clean photo turned off) */}
              {!clean && (
                <>
                  <div className="ad-label">What to keep</div>
                  <label className="ad-check">
                    <input type="radio" name="mode" checked={mode === "product"} onChange={() => setMode("product")} /> The whole box or
                    product <small className="ad-muted">(recommended)</small>
                  </label>
                  <label className="ad-check">
                    <input type="radio" name="mode" checked={mode === "character"} onChange={() => setMode("character")} /> Only the
                    character on the box cover
                  </label>
                </>
              )}

              <div className="ad-label">Also</div>
              {!clean && (
                <label className="ad-check">
                  <input type="checkbox" checked={stickers} onChange={(e) => setStickers(e.target.checked)} /> Take off our price stickers
                </label>
              )}
              <label className="ad-check">
                <input type="checkbox" checked={enlarge} onChange={(e) => setEnlarge(e.target.checked)} /> Make the picture sharper and
                bigger <small className="ad-muted">(best quality, takes longer)</small>
              </label>
              {!clean && (
                <label className="ad-check">
                  <input type="checkbox" checked={look} onChange={(e) => setLook(e.target.checked)} /> Brighter, livelier colours
                </label>
              )}

              <div className="ad-imports__actions">
                <button type="button" className="sh-btn" onClick={send} disabled={busy}>
                  {busy ? "Sending…" : "Send to the photo computer"}
                </button>
                <button type="button" className="sh-btn sh-btn--ghost" onClick={onClose}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}

/** About twice the width of the before and after photos (.ad-photoq__pair). */
const PHOTO_WIDTH = 480;

const LABEL: Record<JobStatus, string> = {
  queued: "Waiting",
  running: "Being worked on",
  done: "Ready to check",
  failed: "Problem",
  applied: "In use",
  rejected: "Not used",
  cancelled: "Cancelled",
};

/** The photo queue: how far each batch has got, and the new photos to check before they are used. */
export function PhotosScreen({ ctx }: { ctx: Ctx }) {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [library, setLibrary] = useState(false);
  const backgrounds = useBackgrounds();
  const queryClient = useQueryClient();

  const load = useCallback(async () => {
    try {
      const r = await api<{ batches: Batch[]; workers: Worker[] }>("/admin/photo-batches");
      setBatches(r.batches);
      setWorkers(r.workers);
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setLoaded(true);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
  }, [load]);
  // while anything is waiting or being worked on; an open batch keeps itself up to date, and this list is loaded again on leaving it
  const busy = batches.some((b) => b.counts.queued + b.counts.running > 0);
  useJobNews("photos", load, { active: busy && !open, every: 30_000 });

  const online = workers.filter((w) => w.online && w.canImprovePhotos);
  const waiting = batches.reduce((n, b) => n + b.counts.queued, 0);

  if (open)
    return (
      <ReviewScreen
        batchId={open}
        ctx={ctx}
        shopBackground={backgrounds.shop}
        onBack={() => {
          setOpen(null);
          void load();
        }}
      />
    );

  return (
    <>
      <div className="ad-toolbar">
        <div className="ad-muted ad-sm" style={{ flex: "1 1 320px" }}>
          Better photos for many products at once. In <b>Products</b>, tick the products, press <b>Redo with Gleamshelf</b> and tick{" "}
          <b>Photos</b>. The photo computer works through them one by one (leave it running overnight), and you check the results here
          before anything changes.
        </div>
        <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => setLibrary((v) => !v)}>
          {library ? "Hide shop background" : `Shop background: ${backgrounds.shop?.name ?? "white"}`}
        </button>
        <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => setHelp((v) => !v)}>
          {help ? "Hide set-up" : "Set-up help"}
        </button>
      </div>
      {library && (
        <BackgroundsLibrary
          ctx={ctx}
          backgrounds={backgrounds}
          // making the older cut-outs transparent takes them off the list of older photos
          onChanged={() => void queryClient.invalidateQueries({ queryKey: MISSING_KEY })}
        />
      )}
      {library && <ProductBackgroundsPanel ctx={ctx} backgrounds={backgrounds} />}

      <section className={`ad-card ad-photoq__status ${online.length ? "is-on" : "is-off"}`}>
        <span className="ad-dot" style={{ background: online.length ? "#3fbf92" : "var(--gold)" }} />
        <div>
          {online.length ? (
            <>
              <b>The photo computer is on</b>
              {online.some((w) => w.working) ? " and working." : " and waiting for photos."}{" "}
              <span className="ad-muted ad-sm">{online.map((w) => w.label).join(", ")}</span>
            </>
          ) : (
            <>
              <b>The photo computer is off or not connected.</b>{" "}
              {waiting > 0 ? `${waiting} photo${waiting === 1 ? " is" : "s are"} waiting for it. ` : ""}
              <span className="ad-muted ad-sm">
                {workers.length ? `Last seen ${ago(workers[0]?.lastSeen ?? null)} (${workers[0]?.label}). ` : ""}Start it on the gaming PC
                and the waiting photos will be done.
              </span>
            </>
          )}
        </div>
      </section>

      {help && (
        <section className="ad-card ad-photoq__help">
          <div className="ad-label">Setting up the photo computer (once)</div>
          <ol>
            <li>On the gaming PC, install Gleamshelf (ask whoever set it up for you).</li>
            <li>
              In <b>Imports</b>, press <b>Connect the app</b> (owner only) and type the address and code it shows into Gleamshelf.
            </li>
            <li>
              Start the photo computer and leave the window open: <code>npm run worker</code>. It can run all night and picks up where it
              stopped.
            </li>
          </ol>
        </section>
      )}

      <MissingTransparent ctx={ctx} onSent={() => void load()} />

      {!loaded && (
        <div className="ad-card">
          <div className="ad-empty">Loading…</div>
        </div>
      )}
      {loaded && batches.length === 0 && (
        <section className="ad-card">
          <div className="ad-empty">Nothing sent yet. In Products, tick some products, press Redo with Gleamshelf and tick Photos.</div>
        </section>
      )}
      <div className="ad-imports">
        {batches.map((b) => (
          <BatchCard key={b.id} batch={b} onOpen={() => setOpen(b.id)} />
        ))}
      </div>
    </>
  );
}

function BatchCard({ batch: b, onOpen }: { batch: Batch; onOpen: () => void }) {
  const total = sum(b.counts);
  const finished = total - b.counts.queued - b.counts.running;
  const pct = total ? Math.round((finished / total) * 100) : 0;
  return (
    <section className="ad-card ad-photoq__batch">
      <div className="ad-photoq__head">
        <b>
          {total} photo{total === 1 ? "" : "s"}
        </b>
        <span className="ad-muted ad-sm">
          sent {when(b.createdAt)} · {b.scope === "all" ? "every photo" : "main photos"}
        </span>
      </div>
      <div className="ad-photoq__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="ad-chips">
        {(["queued", "running", "done", "applied", "rejected", "failed", "cancelled"] as JobStatus[])
          .filter((s) => b.counts[s] > 0)
          .map((s) => (
            <span key={s} className={`sh-chip ad-photoq__chip is-${s}`}>
              {b.counts[s]} {LABEL[s].toLowerCase()}
            </span>
          ))}
      </div>
      <div className="ad-imports__actions">
        <button type="button" className="sh-btn ad-btn-sm" onClick={onOpen}>
          {b.counts.done > 0 ? `Check ${b.counts.done} new photo${b.counts.done === 1 ? "" : "s"}` : "Open"}
        </button>
      </div>
    </section>
  );
}

function ReviewScreen({
  batchId,
  ctx,
  shopBackground,
  onBack,
}: {
  batchId: string;
  ctx: Ctx;
  shopBackground: Background | null;
  onBack: () => void;
}) {
  // a photo with a cut-out is used transparent (on the shop background) unless someone asks for the photo computer's white square instead
  const [white, setWhite] = useState<Record<string, boolean>>({});
  const transparentOf = (j: Job) => !!j.cutout && !white[j.id];
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [onlyLook, setOnlyLook] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  useEscape(() => setZoom(null));

  const load = useCallback(async () => {
    try {
      setJobs((await api<{ batch: { jobs: Job[] } }>(`/admin/photo-batches/${batchId}`)).batch.jobs);
    } catch (e) {
      ctx.flash(errMsg(e));
    }
  }, [batchId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
  }, [load]);
  const running = !!jobs?.some((j) => j.status === "running");
  const working = running || !!jobs?.some((j) => j.status === "queued");
  // a photo being worked on has a progress bar to move, so its news may come more often
  useJobNews("photos", load, { active: working, every: running ? 15_000 : 30_000 });
  const queryClient = useQueryClient();
  // a photo used, turned down, tried again or taken out also changes the list of older photos, which is read again on going back
  const changed = () => {
    void load();
    void queryClient.invalidateQueries({ queryKey: MISSING_KEY });
  };

  const ready = useMemo(() => (jobs ?? []).filter((j) => j.status === "done"), [jobs]);
  const shown = (jobs ?? []).filter((j) => !onlyLook || j.flags.length > 0 || j.status === "failed");

  const act = async (job: Job, what: "apply" | "reject" | "retry") => {
    setBusy(job.id);
    try {
      await api(`/admin/photo-batches/photos/${job.id}/${what}`, {
        method: "POST",
        body: JSON.stringify(what === "apply" && job.cutout && !transparentOf(job) ? { backgroundId: null } : {}),
      });
      if (what === "apply") {
        ctx.flash(`${job.productName}: new photo is now in use`);
        ctx.reload();
      }
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(null);
      changed();
    }
  };
  const applyAll = async () => {
    const clear = ready.some((j) => j.cutout) ? " Photos with a cut-out are saved transparent and show on the shop background." : "";
    if (
      !window.confirm(
        `Use ${ready.length} new photo${ready.length === 1 ? "" : "s"}? Each one takes the place of the product's old photo. The old photos are kept and can be brought back from the product's photos.${clear}`,
      )
    )
      return;
    setBusy("all");
    try {
      // photos switched to the white square go one by one; the rest together, transparent
      const picked = ready.filter((j) => j.cutout && !transparentOf(j));
      for (const j of picked)
        await api(`/admin/photo-batches/photos/${j.id}/apply`, { method: "POST", body: JSON.stringify({ backgroundId: null }) });
      const rest = ready.filter((j) => !picked.includes(j)).map((j) => j.id);
      const r = rest.length
        ? await api<{ applied: number; failed: { product: string; error: string }[] }>(`/admin/photo-batches/${batchId}/apply`, {
            method: "POST",
            body: JSON.stringify({ jobIds: rest }),
          })
        : { applied: 0, failed: [] };
      r.applied += picked.length;
      ctx.flash(
        r.failed.length
          ? `${r.applied} used, ${r.failed.length} could not be used: ${r.failed[0]!.product}: ${r.failed[0]!.error}`
          : `${r.applied} new photo${r.applied === 1 ? "" : "s"} in use`,
      );
      ctx.reload();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(null);
      changed();
    }
  };
  const cancel = async () => {
    try {
      const r = await api<{ cancelled: number }>(`/admin/photo-batches/${batchId}/cancel`, { method: "POST" });
      ctx.flash(`${r.cancelled} waiting photo${r.cancelled === 1 ? "" : "s"} taken out of the queue`);
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      changed();
    }
  };

  return (
    <>
      <div className="ad-toolbar">
        <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={onBack}>
          ← All batches
        </button>
        <div style={{ flex: "1 1 200px" }} />
        <label className="ad-check">
          <input type="checkbox" checked={onlyLook} onChange={(e) => setOnlyLook(e.target.checked)} /> Only photos that need a look
        </label>
        {jobs?.some((j) => j.status === "queued") && (
          <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={cancel}>
            Stop the waiting ones
          </button>
        )}
        <button type="button" className="sh-btn ad-add-btn" onClick={applyAll} disabled={!ready.length || busy !== null}>
          {busy === "all" ? "Working…" : `Use all ${ready.length} ready photo${ready.length === 1 ? "" : "s"}`}
        </button>
      </div>
      {!jobs && (
        <div className="ad-card">
          <div className="ad-empty">Loading…</div>
        </div>
      )}
      <div className="ad-photoq__grid">
        {shown.map((j) => (
          <section key={j.id} className={`ad-card ad-photoq__job is-${j.status}`}>
            <div className="ad-photoq__pair">
              <figure>
                <img
                  {...adminPhoto(j.before, PHOTO_WIDTH)}
                  alt={`${j.productName}, before`}
                  loading="lazy"
                  onClick={() => setZoom(j.before)}
                />
                <figcaption>Before</figcaption>
              </figure>
              <figure>
                {j.after ? (
                  <BackgroundPreview
                    cutoutUrl={transparentOf(j) ? j.cutout : null}
                    background={shopBackground}
                    fallbackUrl={j.after}
                    width={PHOTO_WIDTH}
                    alt={`${j.productName}, after`}
                    onClick={() => setZoom(j.after)}
                  />
                ) : (
                  <div className="ad-photoq__none">{j.status === "applied" ? "In use" : LABEL[j.status]}</div>
                )}
                <figcaption>After</figcaption>
              </figure>
            </div>
            <div className="ad-photoq__info">
              <b>{j.productName || "Product"}</b>
              {j.status === "running" ? (
                <JobProgress progress={j.progress} step={j.step} startedAt={j.startedAt} />
              ) : (
                <span className={`sh-chip ad-photoq__chip is-${j.status}`}>{LABEL[j.status]}</span>
              )}
              {j.status === "done" && j.cutout && (
                <label className="ad-check ad-sm" title="Transparent photos show on the shop background, and change with it">
                  <input
                    type="checkbox"
                    checked={!!white[j.id]}
                    disabled={busy !== null}
                    onChange={(e) => setWhite((w) => ({ ...w, [j.id]: e.target.checked }))}
                  />
                  Use the white square instead of transparent
                </label>
              )}
              {j.flags.length > 0 && (
                <ul className="ad-imports__flags">
                  {j.flags.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              )}
              {j.error && <div className="ad-imports__flags">{j.error}</div>}
              <div className="ad-imports__actions">
                {j.status === "done" && (
                  <>
                    <button type="button" className="sh-btn ad-btn-sm" disabled={busy !== null} onClick={() => act(j, "apply")}>
                      Use this photo
                    </button>
                    <button
                      type="button"
                      className="sh-btn sh-btn--ghost ad-btn-sm"
                      disabled={busy !== null}
                      onClick={() => act(j, "reject")}
                    >
                      Don't use
                    </button>
                  </>
                )}
                {(j.status === "failed" || j.status === "rejected") && (
                  <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" disabled={busy !== null} onClick={() => act(j, "retry")}>
                    Try again
                  </button>
                )}
              </div>
            </div>
          </section>
        ))}
        {jobs && shown.length === 0 && (
          <section className="ad-card">
            <div className="ad-empty">{onlyLook ? "Nothing needs a look." : "No photos."}</div>
          </section>
        )}
      </div>
      {zoom && <PhotoViewer src={zoom} onClose={() => setZoom(null)} />}
    </>
  );
}
