import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from "react";
import { api } from "../../lib/api";
import { ModelDialog } from "../storefront/ModelDialog";
import type { ProductModel } from "../types";
import { inUse } from "./inUse";
import { JobProgress } from "./JobProgress";
import { shopWhen } from "./shopTime";
import {
  PAGE_REFUSED,
  WORKING,
  cmOf,
  heightMmOf,
  hostOf,
  pageOf,
  type ModelEngine,
  type ModelJob,
  type ModelSourcePhoto,
  type ModelSources,
} from "./modelJobs";

/** The product's model as the 3D section holds it (GET /admin/products/:id/model), so a made model can be shown, hidden or removed. */
export interface SavedModel extends ProductModel {
  hidden: boolean;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const statusOf = (e: unknown) => (e as { status?: number } | null)?.status;
/** A server without the model-job routes: its catch-all answers 404 "Route not found." (or nothing), unlike a 404 a route sends itself. */
const routesMissing = (e: unknown) => {
  const said = (e as { payload?: { error?: unknown } } | null)?.payload?.error;
  return statusOf(e) === 404 && (said === undefined || said === "Route not found.");
};
const NO_ROUTES = "The shop's server cannot make 3D models yet (it has no 3D jobs).";
/** A server from before POST /admin/model-jobs/:jobId/use (contract amendment A1) cannot put a model kept with the job on the product. */
const NO_USE =
  "The shop's server is too old to show this model from here. Update the server, or paste the model's address under Set it by hand.";
/** A server from before contract amendment A4 ignores a given page (and looks for photos as usual): its job has no `page` key. */
const NO_PAGE = "This shop's server is older and cannot take a page yet.";

/** How often the section asks for news while the photo computer works (only from the window being used: see inUse.ts). */
const LOOK_EVERY_MS = 15_000;
/** The most photos a model can be made from (the server checks 2 to 6). */
const MAX_PHOTOS = 6;

/** "Maker's photo · segaplaza.jp", "From the web · example.com" or "Your photo". */
function whereFrom(p: ModelSourcePhoto) {
  if (p.from === "shop") return "Your photo";
  const name = p.from === "maker" ? "Maker's photo" : "From the web";
  return p.site ? `${name} · ${p.site}` : name;
}

/** What a photo shows, in plain words ("Front side", "Back"), with "not sure" when the photo computer was not sure. */
function whatItShows(p: ModelSourcePhoto) {
  const side = p.side === "front" ? "Front side" : p.side === "back" ? "Back" : "Another side";
  return p.sure ? side : `${side} (not sure)`;
}

/** "a front, a back and 2 more" from the photos Gleamshelf chose. */
function coverage(chosen: ModelSourcePhoto[]) {
  const front = chosen.some((p) => p.side === "front");
  const back = chosen.some((p) => p.side === "back");
  const rest = chosen.length - (front ? 1 : 0) - (back ? 1 : 0);
  const parts = [front && "a front", back && "a back", rest > 0 && `${rest} more`].filter(Boolean) as string[];
  if (parts.length < 2) return parts[0] ?? `${chosen.length} photos`;
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The ticked photos in the order they are sent: the first ticked front first, the rest as ticked. */
function ordered(ids: string[], byId: Map<string, ModelSourcePhoto>) {
  const front = ids.find((id) => byId.get(id)?.side === "front");
  return front ? [front, ...ids.filter((id) => id !== front)] : ids;
}

/**
 * The photos ticked at first for an engine: Gleamshelf's choice (usable ones only); for a one-photo engine its front (or the first usable
 * front), followed by its back when Gleamshelf chose a usable one (laid over the shape: amendment A3).
 */
function defaultPicks(sources: ModelSources, engine: ModelEngine | undefined, byId: Map<string, ModelSourcePhoto>) {
  const chosen = sources.chosen.filter((id) => byId.get(id)?.usable);
  if (engine?.photos === 1) {
    const front = chosen.find((id) => byId.get(id)?.side === "front") ?? sources.photos.find((p) => p.usable && p.side === "front")?.id;
    const back = chosen.find((id) => byId.get(id)?.side === "back");
    return front ? (back ? [front, back] : [front]) : [];
  }
  return ordered(chosen, byId).slice(0, maxFor(engine));
}
const maxFor = (engine: ModelEngine | undefined) => (engine && engine.photos >= 2 ? Math.min(MAX_PHOTOS, engine.photos) : MAX_PHOTOS);

/** One line for screen readers when the job moves on (said politely, never interrupting). */
function announcement(job: ModelJob | null) {
  if (!job) return "";
  switch (job.status) {
    case "queued":
    case "finding":
      return "Looking for photos of this item.";
    case "found":
      return job.sources?.ready ? "Photos found: enough to make a 3D model." : "Photos found, but not enough for a 3D model yet.";
    case "make_queued":
    case "making":
      return "Making the 3D model.";
    case "made":
      return "3D model made. It is hidden from shoppers until you show it.";
    case "failed":
      return `The 3D job stopped: ${job.error ?? "no reason was given"}.`;
    case "cancelled":
      return "The 3D job was cancelled.";
  }
}

/** "1 second", "8 seconds": a whole number of seconds, never under 1. */
const madeIn = (seconds: number) => {
  const s = Math.max(1, Math.round(seconds));
  return `${s} second${s === 1 ? "" : "s"}`;
};

/**
 * "Start 3D" in a product's "3D model" section: the photo computer looks for photos of the item from different sides (the maker's, the
 * web's and the shop's own), says whether there is enough for a 3D model, and, when there is, staff tick the photos, pick an engine and the
 * real height, and press Generate. A made model starts hidden: staff preview it and press "Show on the website".
 *
 * Developers: the shop server's model-job routes (POST/GET /admin/products/:id/model-job, POST /admin/model-jobs/:jobId/generate | cancel
 * | retry | use), shapes in modelJobs.ts. While a job is working the section asks GET .../model-job every 15 s, only from the window being used
 * (inUse), and once more when the window is used again; nothing is asked while a job is found, made or stopped. The admin has no waiting
 * route for model jobs (Imports has one for drafts), so this is the same slow look the photo queue uses. "Show on the website" (and "Show
 * this one instead") for a made model that is NOT the product's goes through POST /admin/model-jobs/:jobId/use, which writes THIS
 * job's model as the product's, replacing whatever is there; then the product's model is read again (`onMade`). When the job's model is
 * already the product's model (same url, hidden), Show, Hide and Remove go through the product-model route (`onShow`, `onRemove` from
 * ProductModel3D), because /use would rewrite the label and height from the job and drop the poster, losing edits made under "Set it by
 * hand". A server without /use (404 "Route not found.") says one plain line.
 *
 * "Know the product's page?" (contract amendment A4), shown wherever Start 3D or starting again is offered: POST .../model-job with
 * `{ page }`, and the photo computer takes the photos from that page and searches nothing. The address is checked here only for being a
 * full https address (`pageOf`); the server checks the rest and its 400 or 409 words are shown in the panel's error place. A server from
 * before A4 ignores the body and answers with a job without a `page` key: the panel then says so in one plain line (the job it started
 * looks for photos as usual). A job's `page` is shown as "From the page you gave: <host>" while it works and when it is found.
 */
export function ModelJobPanel({
  productId,
  name,
  saved,
  onMade,
  modelRead,
  onShow,
  onRemove,
  savingModel,
}: {
  productId: string;
  name: string;
  saved: SavedModel | null;
  /** The job reached `made` (the server may have written the product's model) or its model was put on the product: read it again. */
  onMade: () => void;
  /** The section is reading the product's model again after `onMade`, or that read failed (then `onMade` reads it again). */
  modelRead: "" | "reading" | "failed";
  /** Show (false) or hide (true) the product's model on the website. */
  onShow: (hidden: boolean) => Promise<void>;
  onRemove: () => Promise<void>;
  /** The section is saving or removing the product's model (its own message says so): the buttons here wait too. */
  savingModel: boolean;
}) {
  const base = `/admin/products/${encodeURIComponent(productId)}/model-job`;
  const [job, setJob] = useState<ModelJob | null | undefined>(undefined);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // a failed read of the job (kept apart from a refused button press, so the next good read clears it and nothing else)
  const [readError, setReadError] = useState("");
  const [noRoutes, setNoRoutes] = useState(false);
  const [preview, setPreview] = useState<ProductModel | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLHeadingElement>(null);

  const [said, setSaid] = useState("");
  const jobRef = useRef<ModelJob | null | undefined>(undefined);
  /**
   * Every new answer about the job goes through here. When the state moves on (not on the first answer, so opening a product says
   * nothing), screen readers hear one polite line; and a job that has just been made wrote the product's model on the server, so the
   * section reads that again.
   */
  const update = useCallback(
    (next: ModelJob | null) => {
      const was = jobRef.current;
      jobRef.current = next;
      setJob(next);
      if (was === undefined || was?.status === next?.status) return;
      setSaid(announcement(next));
      if (next?.status === "made") onMade();
    },
    [onMade],
  );

  // Every read and button press takes a number; a read's answer counts only if nothing started after it, so a slow poll never undoes a
  // Cancel or moves the state backwards. A timer or focus tick is skipped while a read is still waiting (a sleeping server holds reads).
  const seq = useRef(0);
  const reading = useRef(0);
  const load = useCallback(
    async (tick = false) => {
      if (tick && reading.current > 0) return;
      const n = ++seq.current;
      reading.current++;
      try {
        const r = await api<{ job: ModelJob | null }>(base);
        if (n !== seq.current) return;
        setReadError("");
        setNoRoutes(false);
        update(r.job);
      } catch (e) {
        if (n !== seq.current) return;
        // a server without the model-job routes yet: say so plainly, with no buttons, and the by-hand fields still work
        if (routesMissing(e)) return setNoRoutes(true);
        // (a first read that fails leaves the job unknown: never shown as "no job", whose Start 3D would replace a job staff never saw)
        setReadError(errMsg(e));
      } finally {
        reading.current--;
      }
    },
    [base, update],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const locked = !!busy || savingModel;
  const working = !!job && WORKING.includes(job.status);
  useEffect(() => {
    if (!working) return;
    const t = window.setInterval(() => inUse() && void load(true), LOOK_EVERY_MS);
    const back = () => inUse() && void load(true);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [working, load]);

  // Focus is never dropped to the page: when the button that was pressed goes away with the old state (Start 3D, Cancel, Generate, Show on
  // the website...), focus moves to the new state's heading. Only when focus was last inside this section, so opening a product never moves it.
  const focusInside = useRef(false);
  const onFocusIn = () => (focusInside.current = true);
  const onFocusOut = (e: FocusEvent) => {
    const left = e.target as HTMLElement;
    if (e.relatedTarget) {
      // focus moving to another element: outside the section clears the flag
      if (!panelRef.current?.contains(e.relatedTarget as Node)) focusInside.current = false;
    } else if (left.isConnected && !(left as HTMLButtonElement).disabled) {
      // no element gets focus and the old one is still there (not removed, not just disabled): staff clicked plain page, so polling
      // must not pull focus back here later
      focusInside.current = false;
    }
  };
  /** A button here was pressed: when it goes away with the old state, focus goes to the new heading. */
  const pressed = () => (focusInside.current = true);
  useEffect(() => {
    const active = document.activeElement;
    if (focusInside.current && (!active || active === document.body)) headRef.current?.focus();
  }, [job?.status, job?.id, saved?.hidden, saved?.url, busy, savingModel]);
  // "Remove" swaps itself for "Remove the 3D model?" and "Keep it": focus goes to the question, and back to Remove after Keep it
  const confirmRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const wasConfirm = useRef(false);
  useEffect(() => {
    if (wasConfirm.current === confirmRemove) return; // only when the question opens or closes, never on opening the product
    wasConfirm.current = confirmRemove;
    (confirmRemove ? confirmRef : removeRef).current?.focus({ preventScroll: true });
  }, [confirmRemove]);

  /** A button press that POSTs to a job route; `after` runs once the server took it, `missing` replaces "no 3D jobs" for a newer route. */
  const act = async (what: string, path: string, body?: unknown, opts: { after?: (job: ModelJob) => void; missing?: () => void } = {}) => {
    pressed();
    setBusy(what);
    setError("");
    ++seq.current; // a read already waiting started before this press: its answer is ignored
    try {
      const r = await api<{ job: ModelJob }>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
      ++seq.current; // and so is one that started while the press was waiting
      update(r.job);
      opts.after?.(r.job);
    } catch (e) {
      if (routesMissing(e)) return opts.missing ? opts.missing() : setNoRoutes(true);
      setError(errMsg(e));
      // refused (often because the job changed in another window: replaced, cancelled, already retried): read it again, so the screen
      // shows the job as it is now instead of the old state with buttons the server keeps refusing
      void load();
    } finally {
      setBusy("");
    }
  };
  const start = () => act("Asking the photo computer…", base);
  const jobPath = (verb: string) => `/admin/model-jobs/${encodeURIComponent(job!.id)}/${verb}`;
  const cancel = () => act("Cancelling…", jobPath("cancel"));
  const retry = () => act("Trying again…", jobPath("retry"));
  // a server from before A4 answers without a `page` key: it ignored the page (and started looking for photos as usual)
  const givePage = (page: string) =>
    act("Asking the photo computer to use the page…", base, { page }, { after: (j) => !("page" in j) && setError(NO_PAGE) });
  const pageBlock = <GivePage busy={locked} onGive={(page) => void givePage(page)} />;
  const pageLine = job?.page ? <span className="ad-sm ad-modeljob__given">From the page you gave: {hostOf(job.page)}</span> : null;

  const live = (
    <p className="sh-visually-hidden" role="status" aria-live="polite">
      {said}
    </p>
  );
  const messages = (
    <>
      <span className="ad-muted ad-sm ad-modeljob__busy">{busy}</span>
      {error && (
        <span className="ad-error" role="alert">
          {error}
        </span>
      )}
      {readError && readError !== error && (
        <span className="ad-error" role="alert">
          {readError}
        </span>
      )}
    </>
  );
  const head = (text: string) => (
    <h3 className="ad-modeljob__head" ref={headRef} tabIndex={-1}>
      {text}
    </h3>
  );

  let body: ReactNode;
  if (noRoutes) body = <span className="ad-muted ad-sm">{NO_ROUTES}</span>;
  else if (job === undefined && readError)
    body = (
      <>
        {head("Could not read this product's 3D job")}
        <div className="ad-row-gap">
          <button type="button" className="sh-btn" disabled={locked} onClick={() => void load()}>
            Try again
          </button>
        </div>
      </>
    );
  else if (job === undefined) body = <span className="ad-muted ad-sm">Loading…</span>;
  else if (!job)
    body = (
      <>
        {head("Make a 3D model from photos")}
        <span className="ad-muted ad-sm">
          The photo computer looks for photos of this item from different sides, online and in your own photos, and says whether there is
          enough to make a 3D model.
        </span>
        <div className="ad-row-gap">
          <button type="button" className="sh-btn" onClick={() => void start()} disabled={locked}>
            Start 3D
          </button>
        </div>
        {pageBlock}
      </>
    );
  else if (job.status === "queued" || job.status === "finding" || job.status === "make_queued" || job.status === "making") {
    const finding = job.status === "queued" || job.status === "finding";
    const waiting = job.status === "queued" || job.status === "make_queued";
    body = (
      <>
        {head(finding ? "Looking for photos of this item" : "Making the 3D model")}
        {pageLine}
        <JobProgress
          progress={job.progress}
          step={job.step ?? (waiting ? "Waiting for the photo computer…" : null)}
          startedAt={finding ? job.createdAt : null}
        />
        <span className="ad-muted ad-sm">
          {finding
            ? "You can leave this page: the photo computer carries on, and the photos are here when you come back."
            : "This runs on the shop's own photo computer and can take several minutes. You can leave this page."}
        </span>
        <div className="ad-row-gap">
          <button type="button" className="sh-btn sh-btn--ghost" onClick={() => void cancel()} disabled={locked}>
            Cancel
          </button>
        </div>
      </>
    );
  } else if (job.status === "found" && job.sources)
    body = (
      <Found
        key={job.id}
        job={job}
        sources={job.sources}
        busy={locked}
        head={head}
        act={act}
        jobPath={jobPath}
        start={start}
        pageLine={pageLine}
        pageBlock={pageBlock}
      />
    );
  else if (job.status === "made" && job.model) {
    const m = job.model;
    const model: ProductModel = { url: m.url, kind: "ai", label: m.label, heightMm: m.heightMm, posterUrl: null };
    // the product's model as last read decides (it is fresher than the job's onProduct after a hide or remove here)
    const current = saved && saved.url === m.url ? saved : null;
    // POST .../use writes THIS job's model as the product's, shown; then the product's model is read again. Only for a model that is not
    // the product's yet: /use rewrites label and height from the job and drops the poster, so the product's own model is shown by the PUT
    const use = () =>
      act(
        "Showing the 3D model on the website…",
        jobPath("use"),
        { hidden: false },
        {
          after: () => {
            setSaid("The 3D model is on the website now.");
            onMade();
          },
          missing: () => setError(NO_USE),
        },
      );
    body = (
      <>
        {head("3D model made")}
        <p className="ad-modeljob__say">{m.label}</p>
        <span className="ad-muted ad-sm">
          {m.heightMm != null ? `Real size: ${cmOf(m.heightMm)} cm tall` : "No real height: shoppers get no view on their own shelf."}
          {` · made in ${m.seconds < 90 ? madeIn(m.seconds) : `${Math.round(m.seconds / 60)} min`}`}
          {/* with photos laid over the shape the server's sentence says what came from where: nothing of ours is added */}
          {!m.laid && ` from ${m.photoIds.length} photo${m.photoIds.length === 1 ? "" : "s"}`}
        </span>
        {current ? (
          <span className="ad-sm">
            {current.hidden
              ? "Hidden from shoppers until you show it. Preview it first."
              : "On the website: shoppers can open it from the product's photos."}
          </span>
        ) : modelRead === "reading" ? (
          <span className="ad-muted ad-sm">Reading the product's model…</span>
        ) : modelRead === "failed" ? (
          <span className="ad-sm">
            Could not read the product's model, so it cannot be shown or hidden here yet.{" "}
            <button type="button" className="ad-link" onClick={onMade} disabled={locked}>
              Read it again
            </button>
          </span>
        ) : saved ? (
          <span className="ad-sm">
            {saved.hidden
              ? "This product has another 3D model, hidden from shoppers. Preview this one, then show it instead."
              : "Another 3D model is on the website for this product now. It stays there until you show this new one."}
          </span>
        ) : (
          <span className="ad-sm">
            {m.onProduct
              ? "This model was removed from the product. It is kept with the job: you can still show it."
              : "This product has no 3D model on the website. This one is kept with the job, hidden from shoppers until you show it."}
          </span>
        )}
        <div className="ad-row-gap">
          <button type="button" className="sh-btn sh-btn--ghost" onClick={() => setPreview(model)}>
            Preview
          </button>
          {current ? (
            current.hidden ? (
              <button type="button" className="sh-btn" onClick={() => (pressed(), void onShow(false))} disabled={locked}>
                Show on the website
              </button>
            ) : (
              <button type="button" className="sh-btn sh-btn--ghost" onClick={() => (pressed(), void onShow(true))} disabled={locked}>
                Hide from the website
              </button>
            )
          ) : (
            modelRead === "" && (
              <button type="button" className="sh-btn" onClick={() => void use()} disabled={locked}>
                {saved ? "Show this one instead" : "Show on the website"}
              </button>
            )
          )}
          {current &&
            (confirmRemove ? (
              <>
                <button
                  ref={confirmRef}
                  type="button"
                  className="ad-link ad-modeljob__danger"
                  disabled={locked}
                  onClick={() => {
                    pressed();
                    setConfirmRemove(false);
                    void onRemove();
                  }}
                >
                  Remove the 3D model?
                </button>
                <button type="button" className="ad-link" onClick={() => setConfirmRemove(false)} disabled={locked}>
                  Keep it
                </button>
              </>
            ) : (
              <button ref={removeRef} type="button" className="ad-link" onClick={() => setConfirmRemove(true)} disabled={locked}>
                Remove
              </button>
            ))}
          <button type="button" className="ad-link" onClick={() => void start()} disabled={locked}>
            Start again
          </button>
        </div>
        <span className="ad-muted ad-sm">
          Start again looks for photos once more. The product's model stays as it is while the new one is made; a model on the website stays
          there until you show the new one.
        </span>
        {pageBlock}
      </>
    );
  } else {
    // failed, cancelled, or a state this website does not know yet (a newer server)
    const failed = job.status === "failed";
    body = (
      <>
        {head(
          failed ? "The 3D job stopped" : job.status === "cancelled" ? "The 3D job was cancelled" : "The 3D job is in an unknown state",
        )}
        {failed && <span className="ad-sm">{job.error ?? "The photo computer did not say why."}</span>}
        <div className="ad-row-gap">
          {failed && (
            <button type="button" className="sh-btn" onClick={() => void retry()} disabled={locked}>
              Try again
            </button>
          )}
          <button type="button" className={failed ? "sh-btn sh-btn--ghost" : "sh-btn"} onClick={() => void start()} disabled={locked}>
            Start again
          </button>
        </div>
        {failed && (
          <span className="ad-muted ad-sm">Try again picks up where it stopped; Start again looks for photos from the beginning.</span>
        )}
        {pageBlock}
      </>
    );
  }

  return (
    <div className="ad-modeljob" ref={panelRef} onFocus={onFocusIn} onBlur={onFocusOut}>
      {live}
      {body}
      {messages}
      {preview && <ModelDialog model={preview} name={name} onClose={() => setPreview(null)} />}
    </div>
  );
}

/** The words on a photo's box: what ticking it does, or why it cannot be ticked. */
function tickLabel(p: ModelSourcePhoto, on: boolean, onePhoto: boolean) {
  if (!p.usable) return "Cannot be used";
  if (!onePhoto) return "Use it";
  if (p.side === "front") return on ? "The front: always used" : "Use this front instead";
  if (p.side === "back") return "Lay it over the back";
  return "Not for this engine";
}

/** Status `found`: the photos with where each is from and what it shows, the verdict, and (when there is enough) Generate. */
function Found({
  job,
  sources,
  busy,
  head,
  act,
  jobPath,
  start,
  pageLine,
  pageBlock,
}: {
  job: ModelJob;
  sources: ModelSources;
  busy: boolean;
  head: (text: string) => ReactNode;
  act: (what: string, path: string, body?: unknown) => Promise<void>;
  jobPath: (verb: string) => string;
  start: () => Promise<void>;
  /** "From the page you gave: <host>" when staff gave the page for this job, else null. */
  pageLine: ReactNode;
  /** "Know the product's page?": look again on a page staff give. */
  pageBlock: ReactNode;
}) {
  const ids = useId();
  const byId = useMemo(() => new Map(sources.photos.map((p) => [p.id, p])), [sources.photos]);
  // a ready engine that takes several photos first (it can use Gleamshelf's choice as it is), else the first ready one
  const firstReady = sources.engines.find((e) => e.ready && e.photos >= 2) ?? sources.engines.find((e) => e.ready);
  const [engineId, setEngineId] = useState(firstReady?.id ?? "");
  const engine = sources.engines.find((e) => e.id === engineId && e.ready);
  const onePhoto = engine?.photos === 1;
  const [picked, setPicked] = useState<string[]>(() => defaultPicks(sources, firstReady, byId));
  const [heightCm, setHeightCm] = useState(sources.heightMm != null ? cmOf(sources.heightMm) : "");
  const [problem, setProblem] = useState("");
  // photos matched to the product by a shop page's title only need a person's word (amendment A2): a box that is never pre-ticked
  const [confirmed, setConfirmed] = useState(false);
  const waitsForTick = !!sources.confirm && !confirmed;

  const chosen = sources.chosen.map((id) => byId.get(id)).filter((p): p is ModelSourcePhoto => !!p);
  const max = maxFor(engine);
  const min = onePhoto ? 1 : 2;
  const sendIds = ordered(picked, byId);
  // one-photo engine: the shape comes from the front; a ticked back photo is laid over it with the front (amendment A3)
  const backTicked = onePhoto && sendIds.some((id) => byId.get(id)?.side === "back");
  const anyBack = sources.photos.some((p) => p.usable && p.side === "back");
  // the sentence shown before Generate: the engine's own when it has one, else the several-photo one (never for a one-photo engine)
  const engineSay = engine?.wouldSay ?? null;
  const say = engineSay ?? (onePhoto ? null : sources.wouldSay);
  // each sentence is written for Gleamshelf's own choice of photos: it is the model's sentence only when exactly those are sent
  const sayFor = engineSay ? defaultPicks(sources, engine, byId) : ordered(sources.chosen, byId);
  const asChosen = sendIds.join() === sayFor.join();
  // whether staff changed the ticks, or only the engine took fewer photos than Gleamshelf chose
  const staffChanged = sendIds.join() !== defaultPicks(sources, engine, byId).join();

  const pickEngine = (id: string) => {
    const next = sources.engines.find((e) => e.id === id);
    setEngineId(id);
    // a one-photo engine takes the front (and one back); going back to a many-photo engine restores Gleamshelf's choice
    if ((next?.photos === 1) !== onePhoto) setPicked(defaultPicks(sources, next, byId));
    setProblem("");
  };
  const toggle = (p: ModelSourcePhoto, on: boolean) => {
    setProblem("");
    if (onePhoto) {
      const fronts = picked.filter((id) => byId.get(id)?.side === "front");
      const backs = picked.filter((id) => byId.get(id)?.side === "back");
      // the front cannot be unticked (ticking another front swaps it); one back at most (ticking another back swaps it)
      if (p.side === "front") return on && setPicked([p.id, ...backs]);
      if (p.side === "back") return setPicked(on ? [...fronts.slice(0, 1), p.id] : fronts.slice(0, 1));
      return;
    }
    if (on && picked.length >= max) return setProblem(`At most ${max} photos: untick one first.`);
    setPicked(on ? [...picked, p.id] : picked.filter((id) => id !== p.id));
  };

  const generate = () => {
    if (!engine) return setProblem("Pick an engine that is ready.");
    if (onePhoto) {
      const [front, back, ...more] = sendIds;
      if (!front || byId.get(front)?.side !== "front") return setProblem("Tick a photo of the front: the shape is made from it.");
      if (more.length || (back && byId.get(back)?.side !== "back"))
        return setProblem("With this engine, tick the front and at most one photo of the back.");
    } else {
      if (sendIds.length < min || sendIds.length > max) return setProblem(`Tick ${min} to ${max} photos.`);
      if (byId.get(sendIds[0])?.side !== "front") return setProblem("Tick a photo of the front: the model is made front first.");
    }
    const heightMm = heightMmOf(heightCm);
    if (heightMm === undefined) return setProblem("Give the real height in cm (0.5 to 300), or leave it blank.");
    if (waitsForTick) return setProblem("Tick the box first if these photos show this exact product.");
    setProblem("");
    void act("Sending to the photo computer…", jobPath("generate"), {
      photoIds: sendIds,
      engine: engine.id,
      heightMm,
      ...(sources.confirm ? { confirmed: true } : {}),
    });
  };

  return (
    <>
      {head(sources.ready ? "Photos found: enough for a 3D model" : "Photos found: not enough for a 3D model yet")}
      {pageLine}
      <p className="ad-modeljob__verdict">
        {sources.ready
          ? `Enough to make a 3D model: ${coverage(chosen)}.`
          : `Not enough yet: ${sources.missing.length ? sources.missing.join("; ") : "the photo computer did not say what is missing"}.`}
      </p>
      {sources.notes.length > 0 && (
        <ul className="ad-modeljob__notes ad-muted ad-sm">
          {sources.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      {sources.photos.length === 0 ? (
        <span className="ad-muted ad-sm">No photos of this item were found.</span>
      ) : (
        <fieldset className="ad-modeljob__photos">
          <legend className="ad-sm">
            {sources.ready
              ? onePhoto
                ? "The front photo the shape is made from, and one back photo to lay over it if you like"
                : `Photos to make it from (${min} to ${max}; the first ticked front goes first)`
              : "What was found"}
          </legend>
          {sources.photos.map((p) => {
            const on = picked.includes(p.id);
            // a one-photo engine: the ticked front stays ticked, another front swaps it, one back may be added, nothing else
            const canTick = sources.ready && p.usable && (!onePhoto || (p.side === "front" && !on) || p.side === "back");
            const order = on ? sendIds.indexOf(p.id) + 1 : 0;
            const lineId = `${ids}-${p.id}`;
            return (
              <div key={p.id} className={`ad-modeljob__photo${on ? " is-on" : ""}${p.usable ? "" : " is-unusable"}`}>
                <img src={p.thumbUrl} alt={`${whatItShows(p)}, ${whereFrom(p)}`} loading="lazy" />
                {order > 0 && (
                  <span className="ad-modeljob__order" aria-hidden="true">
                    {order}
                  </span>
                )}
                <span className="ad-modeljob__line" id={lineId}>
                  <b>{whereFrom(p)}</b>
                  <span>{whatItShows(p)}</span>
                  {!p.usable && <span className="ad-muted">Does not count: {p.why ?? "not usable"}</span>}
                </span>
                {sources.ready && (
                  <label className="ad-modeljob__tick">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!canTick || busy}
                      aria-describedby={lineId}
                      onChange={(e) => toggle(p, e.target.checked)}
                    />
                    {tickLabel(p, on, onePhoto)}
                  </label>
                )}
                {p.address && (
                  <a className="ad-link ad-sm" href={p.address} target="_blank" rel="noreferrer noopener">
                    Where it is from ↗
                  </a>
                )}
              </div>
            );
          })}
        </fieldset>
      )}
      {sources.ready && onePhoto && (backTicked || anyBack) && (
        <span className="ad-sm">
          {backTicked
            ? "The back photo is laid over the shape, so the back is not a guess."
            : "Tick a photo of the back too and it is laid over the shape, so the back is not a guess."}
        </span>
      )}

      {sources.ready ? (
        <>
          <fieldset className="ad-modeljob__engines">
            <legend className="ad-sm">Engine</legend>
            {sources.engines.length === 0 && <span className="ad-muted ad-sm">This photo computer has no 3D engine.</span>}
            {sources.engines.length > 0 && !firstReady && (
              <span className="ad-sm">No engine is ready on this photo computer: each one says why below.</span>
            )}
            {sources.engines.map((e) => (
              <label key={e.id} className={`ad-modeljob__engine${e.ready ? "" : " is-off"}`}>
                <input
                  type="radio"
                  name={`${ids}-engine`}
                  value={e.id}
                  checked={engineId === e.id}
                  disabled={!e.ready || busy}
                  onChange={() => pickEngine(e.id)}
                />
                <span>
                  {e.name}{" "}
                  <span className="ad-muted">
                    ·{" "}
                    {e.photos === 1
                      ? "shape from one front photo, a back photo may be laid over it"
                      : `up to ${Math.min(MAX_PHOTOS, e.photos)} photos`}
                  </span>
                  {!e.ready && <span className="ad-muted"> · {e.why ?? "not ready on this computer"}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <label className="ad-field ad-modeljob__height">
            <span className="ad-field__top">
              Real height in cm <small className="ad-muted">(optional; without it there is no view on the shopper's shelf)</small>
            </span>
            {/* text, not number: a number field reports "18,5" or "18cm" as blank, which would send no height without a word */}
            <input
              className="sh-input"
              type="text"
              inputMode="decimal"
              value={heightCm}
              disabled={busy}
              onChange={(e) => setHeightCm(e.target.value)}
            />
            {sources.heightFrom && (
              <small className="ad-muted">Read from the maker's page: “{sources.heightFrom}”. Check it is the item's own height.</small>
            )}
          </label>
          <div className="ad-modeljob__sentence">
            {say && asChosen ? (
              <>
                <span className="ad-sm">The model will carry this sentence:</span>
                <p className="ad-modeljob__say">{say}</p>
              </>
            ) : say ? (
              <>
                <span className="ad-sm">With the photos Gleamshelf chose, the sentence would be:</span>
                <p className="ad-modeljob__say">{say}</p>
                <span className="ad-sm">
                  {staffChanged
                    ? "You changed the photos, so the model's sentence will differ: the photo computer writes it from the photos sent."
                    : "This engine uses fewer photos than Gleamshelf chose, so the model's sentence will differ: the photo computer writes it from the photos sent."}
                </span>
              </>
            ) : backTicked ? (
              <span className="ad-sm">
                The photo computer makes the shape by AI from the front photo, then lays the front and back photos over it; the sides are
                the AI's guess. It writes the model's sentence from what it did.
              </span>
            ) : onePhoto ? (
              <span className="ad-sm">
                The photo computer writes the model's sentence from the photo sent: it says the model was made by AI, from how many photos
                and where they came from.
              </span>
            ) : (
              <span className="ad-sm">
                The photo computer writes the model's sentence from the photos sent: it says the model was made by AI, from how many photos
                and where they came from, and that no part of it is a photograph.
              </span>
            )}
            {/* the engine's own sentence, when it is the model's, already says what is guessed */}
            {onePhoto && !backTicked && !(say && asChosen) && (
              <span className="ad-sm">
                <b>This engine uses one front photo:</b> the back and sides of the model will be the AI's guess, and the sentence will say
                so.
              </span>
            )}
          </div>
          <span className="ad-muted ad-sm">
            This runs on the shop's own photo computer and costs nothing. The model is hidden from shoppers until you preview it and show
            it.
          </span>
          {sources.confirm && (
            <div className="ad-modeljob__confirm">
              <p className="ad-modeljob__say" id={`${ids}-confirm`}>
                {sources.confirm}
              </p>
              <label className="ad-modeljob__tick">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  aria-describedby={`${ids}-confirm`}
                  onChange={(e) => {
                    setConfirmed(e.target.checked);
                    setProblem("");
                  }}
                />
                Yes, these photos show this exact product
              </label>
            </div>
          )}
          {problem && (
            <span className="ad-error" role="alert">
              {problem}
            </span>
          )}
          {waitsForTick && (
            <span className="ad-sm" id={`${ids}-waits`}>
              Generate waits for your tick: only you can say these photos show this exact product.
            </span>
          )}
          <div className="ad-row-gap">
            <button
              type="button"
              className="sh-btn"
              onClick={generate}
              disabled={busy || !engine || waitsForTick}
              aria-describedby={waitsForTick ? `${ids}-waits` : undefined}
            >
              Generate 3D model
            </button>
            <button type="button" className="ad-link" onClick={() => void start()} disabled={busy}>
              Look again
            </button>
          </div>
        </>
      ) : (
        <>
          <span className="ad-sm">
            To make one, add what is missing: your own photos of the item out of its box (front, back and its sides, all in the same pose)
            on this product, or a maker's page with more angles. Then look again.
          </span>
          <div className="ad-row-gap">
            <button type="button" className="sh-btn" onClick={() => void start()} disabled={busy}>
              Look again
            </button>
          </div>
        </>
      )}
      {pageBlock}
      <span className="ad-muted ad-sm">Found {shopWhen(job.updatedAt)}.</span>
    </>
  );
}

/**
 * "Know the product's page?": staff paste the address of the maker's page for this product and the photo computer takes the photos from
 * it, searching nothing (contract amendment A4). An empty or non-https address is stopped here with the server's own words; the rest is
 * the server's to check.
 */
function GivePage({ busy, onGive }: { busy: boolean; onGive: (page: string) => void }) {
  const ids = useId();
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const give = (e: FormEvent) => {
    e.preventDefault();
    const page = pageOf(typed);
    if (!page) return setProblem(PAGE_REFUSED);
    setProblem("");
    onGive(page);
  };
  return (
    <section className="ad-modeljob__page" aria-labelledby={`${ids}-head`}>
      <h4 className="ad-modeljob__pagehead" id={`${ids}-head`}>
        Know the product's page?
      </h4>
      <span className="ad-muted ad-sm" id={`${ids}-line`}>
        Paste the address of the maker's page for this product and the photos are taken from it. Nothing is searched.
      </span>
      {/* noValidate: the browser's own bubble for a url field would hide the plain line below */}
      <form className="ad-modeljob__pageform" onSubmit={give} noValidate>
        <label className="sh-visually-hidden" htmlFor={`${ids}-page`}>
          Address of the product's page
        </label>
        <input
          id={`${ids}-page`}
          className="sh-input"
          type="url"
          inputMode="url"
          placeholder="https://"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          disabled={busy}
          aria-describedby={`${ids}-line`}
          aria-invalid={problem ? true : undefined}
          onChange={(e) => {
            setTyped(e.target.value);
            setProblem("");
          }}
        />
        <button type="submit" className="sh-btn sh-btn--ghost" disabled={busy}>
          Use this page
        </button>
      </form>
      {problem && (
        <span className="ad-error" role="alert">
          {problem}
        </span>
      )}
    </section>
  );
}
