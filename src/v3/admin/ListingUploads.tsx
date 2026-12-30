import { useCallback, useEffect, useRef, useState } from "react";
import { inUse } from "./inUse";
import { api } from "../../lib/api";
import { preparePhoto } from "./preparePhoto";
import { JobProgress } from "./JobProgress";
import type { Ctx } from "./Screens";
import { CleanPolishOptions } from "./CleanPolishOptions";
import { useCleanPolish } from "./cleanPolish";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";
interface Job {
  id: string;
  fileName: string;
  status: JobStatus;
  draftId: string | null;
  draftTitle: string | null;
  draftStatus: string | null;
  flags: string[];
  error: string | null;
  createdAt: string;
  progress: number | null;
  step: string | null;
  startedAt: string | null;
  heardAt?: string | null;
  alreadyInShop: string | null;
}
interface Worker {
  id: string;
  label: string;
  lastSeen: string | null;
  online: boolean;
  canCreateListings: boolean;
  /** The clean product photo model is set up on it. */
  canCleanPhotos?: boolean;
  note?: string | null;
  /** The admin asked it to try web search now (Try search now) and it has not picked that up yet. */
  searchRetryRequestedAt?: string | null;
  working: number;
}
/** Try search now: being sent, sent and waiting for the photo computer, picked up by it (and when), or picked up and search still not answering. */
type Retry = { at: "sending" } | { at: "asked" } | { at: "picked"; since: number; seen: string | null } | { at: "blocked" } | null;
/** After the photo computer picks up Try search now, how long its own search check may take before the note it still shows counts as its answer. */
const RETRY_CHECK_MS = 45_000;
interface Listing {
  jobs: Job[];
  counts: Record<JobStatus, number>;
  workers: Worker[];
}

const LABEL: Record<JobStatus, string> = {
  queued: "Waiting",
  running: "Being worked on",
  done: "Draft ready",
  failed: "Problem",
  cancelled: "Cancelled",
};
const MAX_PHOTOS = 40;
/** A photo being worked on with no report for this long: the photo computer may have stopped. */
const QUIET_MS = 3 * 60_000;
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
/**
 * "Make drafts from photos": the admin picks photos of products that are not in the shop yet. The photo computer (the Gleamshelf app on the shop's own computer) cleans each
 * photo, reads the box, looks the product up on the web and writes a draft: title, description, category and series. The drafts appear in the list below to be checked;
 * the price and stock are always typed by a person.
 */
export function ListingUploads({ ctx, onChanged }: { ctx: Ctx; onChanged: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [unreadable, setUnreadable] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const [mode, setMode] = useState<"product" | "character">("product");
  const [enlarge, setEnlarge] = useState(true);
  // on by default: the figure alone, with no box print (the photo computer's Clean product photo), and the maker's own photos from its website
  const [clean, setClean] = useState(true);
  const [official, setOfficial] = useState(true);
  const [polish, setPolish] = useCleanPolish();
  const [state, setState] = useState<Listing | null>(null);
  // the shop server could not be reached on the last look: said on screen (not just flashed once), and looked at again until it answers
  const [unreachable, setUnreachable] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setState(await api<Listing>("/admin/listing-jobs"));
      setUnreachable(false);
    } catch (e) {
      if ((e as { status?: number }).status === 0) setUnreachable(true);
      else ctx.flash(errMsg(e));
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
  }, [load]);
  const active = !!state && state.counts.queued + state.counts.running > 0;
  const runningNow = (state?.counts.running ?? 0) > 0;
  // while photos are waiting or being worked on, look again every 20 seconds, and refresh the drafts when something finishes
  const finished = state?.counts.done ?? 0;
  const lastFinished = useRef(finished);
  useEffect(() => {
    if (finished !== lastFinished.current) {
      lastFinished.current = finished;
      onChanged();
    }
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!active && !unreachable) return;
    // a photo waiting or being worked on: look every 5 seconds, so a start or a moving progress bar shows at once; while the server is not answering, every 20
    // only from the window being used, every 15 s (it was 5 s in every open tab: the database's free egress went in two days)
    const t = setInterval(
      () => {
        if (inUse()) void load();
      },
      active ? 15_000 : 30_000,
    );
    return () => clearInterval(t);
  }, [active, runningNow, unreachable, load]);

  const pick = async (list: FileList | null) => {
    if (!list?.length) return;
    setPreparing(true);
    const ready: File[] = [...files];
    const bad: string[] = [];
    for (const f of [...list]) {
      if (ready.length >= MAX_PHOTOS) {
        bad.push(`${f.name} (at most ${MAX_PHOTOS} photos at a time)`);
        continue;
      }
      const p = await preparePhoto(f);
      if (p) ready.push(p);
      else bad.push(f.name);
    }
    setFiles(ready);
    setUnreadable(bad);
    setPreparing(false);
    if (input.current) input.current.value = "";
  };

  const send = async () => {
    if (!files.length) return;
    setSending(true);
    try {
      const form = new FormData();
      for (const f of files) form.append("photos", f, f.name);
      form.append("options", JSON.stringify({ mode, enlarge, clean, official, polish }));
      const r = await api<{ queued: number }>("/admin/listing-jobs", { method: "POST", body: form });
      ctx.flash(
        worker
          ? `${r.queued} photo${r.queued === 1 ? "" : "s"} sent to the photo computer`
          : `${r.queued} photo${r.queued === 1 ? "" : "s"} saved, but no photo computer can write drafts right now: they wait in line until one can (see the note above)`,
      );
      setFiles([]);
      setUnreadable([]);
      await load();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setSending(false);
    }
  };
  const act = async (id: string, what: "cancel" | "retry") => {
    try {
      await api(`/admin/listing-jobs/${id}/${what}`, { method: "POST" });
      await load();
    } catch (e) {
      ctx.flash(errMsg(e));
    }
  };

  const worker = state?.workers.find((w) => w.online && w.canCreateListings);
  // connected, but cannot write drafts right now (web search down, no vision model): it says why
  // (of several, the one held up by web search first: that one can be helped from here)
  const saysSearch = (w: Worker) => !!w.note?.toLowerCase().includes("web search");
  const limited = !worker ? (state?.workers.find((w) => w.online && saysSearch(w)) ?? state?.workers.find((w) => w.online)) : undefined;
  // web search is not answering there: it rests and asks again by itself later, and Try search now asks it to look at once (never for the vision model note)
  const searchBlocked = !!limited && saysSearch(limited);
  const retryPending = !!limited?.searchRetryRequestedAt;
  const [retry, setRetry] = useState<Retry>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const retrySearch = async () => {
    setRetry({ at: "sending" });
    setRetryError(null);
    try {
      await api("/admin/listing-jobs/retry-search", { method: "POST" });
      setRetry({ at: "asked" });
      await load();
    } catch (e) {
      setRetry(null);
      setRetryError(errMsg(e));
    }
  };
  // follow the request on each look: picked up once the shop no longer holds it, and still blocked once the photo computer has reported again (or had time to)
  useEffect(() => {
    if (retry?.at === "sending") return;
    if (!retry || retry.at === "blocked") {
      if (searchBlocked && retryPending)
        setRetry({ at: "asked" }); // asked before this page was opened, or by somebody else: follow that too
      else if (retry && !searchBlocked) setRetry(null);
      return;
    }
    if (!searchBlocked) {
      setRetry(null); // search answers again (or the photo computer went away): nothing more to say
      return;
    }
    if (retry.at === "asked" && !retryPending) setRetry({ at: "picked", since: Date.now(), seen: limited?.lastSeen ?? null });
    else if (retry.at === "picked" && (limited?.lastSeen !== retry.seen || Date.now() - retry.since > RETRY_CHECK_MS))
      setRetry({ at: "blocked" });
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  // while waiting for the answer, look every 5 seconds (only from the window being used), and every 15 after 2 minutes: a photo computer in
  // the middle of a photo picks the request up when that photo is done
  const following = retry?.at === "asked" || retry?.at === "picked";
  useEffect(() => {
    if (!following) return;
    let looks = 0;
    const t = setInterval(() => {
      looks++;
      if ((looks <= 24 || looks % 3 === 0) && inUse()) void load();
    }, 5_000);
    return () => clearInterval(t);
  }, [following, load]);
  const lastSeen = state?.workers[0] ?? null;
  // place in line of each waiting photo (oldest first)
  const line = new Map(
    (state?.jobs ?? [])
      .filter((j) => j.status === "queued")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((j, i) => [j.id, i]),
  );
  const waitingLabel = (j: Job) => {
    if (!worker) return limited ? "Waiting: photo computer can't write drafts" : "Waiting: no photo computer";
    const ahead = line.get(j.id) ?? 0;
    const waited = Math.max(0, Math.floor((Date.now() - Date.parse(j.createdAt)) / 1000));
    const clock = `${Math.floor(waited / 60)}:${String(waited % 60).padStart(2, "0")}`;
    return ahead ? `Waiting · ${ahead} ahead · ${clock}` : `Starting in a moment · ${clock}`;
  };
  const anyWaiting = (state?.jobs ?? []).some((j) => j.status === "queued" || j.status === "running");
  // the waiting clocks tick every second
  const [, tick] = useState(0);
  useEffect(() => {
    if (!anyWaiting) return;
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [anyWaiting]);
  const quietFor = (j: Job) => (j.status === "running" && j.heardAt ? Date.now() - Date.parse(j.heardAt) : 0);
  const recent = (state?.jobs ?? [])
    .filter((j) => j.status !== "cancelled" || Date.now() - Date.parse(j.createdAt) < 86_400_000)
    .slice(0, 40);
  return (
    <section className="ad-card ad-uploads">
      <div className="ad-uploads__head">
        <b>Make drafts from photos</b>
        <span className="ad-muted ad-sm">
          Pick photos of products that are not in the shop yet. Each becomes a draft below, with a cleaned photo, title, description,
          category and series. You type the price and stock.
        </span>
      </div>

      {unreachable && (
        <div className="ad-uploads__status is-down" role="alert">
          <span className="ad-dot" style={{ background: "var(--red)" }} />
          <span>
            <b>Can't reach the shop server.</b> It may be starting up or down. This list is checked again every 20 seconds and updates by
            itself when it answers.
          </span>
        </div>
      )}
      <div className={`ad-uploads__status ${worker ? "is-on" : "is-off"}`} role="status">
        <span className="ad-dot" style={{ background: worker ? "#3fbf92" : limited ? "#d9a400" : "var(--red)" }} />
        {worker ? (
          <span>
            <b>{worker.label}</b> is connected and can write drafts{worker.working ? ` (working on ${worker.working} now)` : ""}.
          </span>
        ) : limited ? (
          <span>
            <b>{limited.label}</b> is connected but cannot write drafts right now
            {limited.note ? `: ${limited.note}` : " (it only improves photos)"}. Photos you send wait in line until it can.
          </span>
        ) : (
          <span>
            <b>The photo computer is off or not connected</b>
            {lastSeen ? ` (last seen ${ago(lastSeen.lastSeen)}, ${lastSeen.label})` : ""}. Photos you send wait in line until it is on: on
            the shop's photo computer, run <code>npm run worker</code> in the Gleamshelf folder and leave it open.
          </span>
        )}
      </div>
      {searchBlocked && (
        <div className="ad-uploads__pick">
          <button
            type="button"
            className="sh-btn sh-btn--ghost"
            onClick={() => void retrySearch()}
            disabled={retry?.at === "sending" || following || retryPending}
          >
            {retry?.at === "sending" ? "Asking…" : "Try search now"}
          </button>
          <span className="ad-muted ad-sm" role="status">
            {retry?.at === "blocked"
              ? "Web search is still not answering. The photo computer tries again by itself within the hour."
              : following || retryPending
                ? "Asked the photo computer to try web search now. If it is working on a photo, it finishes that first."
                : null}
          </span>
          {retryError && (
            <span className="ad-uploads__warn" role="alert">
              {retryError}
            </span>
          )}
        </div>
      )}

      <div className="ad-uploads__pick">
        <input
          ref={input}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          hidden
          onChange={(e) => {
            void pick(e.target.files);
          }}
        />
        <button type="button" className="sh-btn sh-btn--ghost" onClick={() => input.current?.click()} disabled={preparing || sending}>
          {preparing ? "Reading photos…" : files.length ? "Add more photos" : "Choose photos"}
        </button>
        {files.length > 0 && (
          <span className="ad-muted">
            {files.length} photo{files.length === 1 ? "" : "s"} ready
          </span>
        )}
      </div>
      {unreadable.length > 0 && (
        <div className="ad-uploads__warn">
          These could not be read, so they are left out (they may be damaged or not photos): {unreadable.join(", ")}
        </div>
      )}
      {files.length > 0 && (
        <>
          <div className="ad-uploads__files">
            {files.map((f, i) => (
              <span key={f.name + i} className="ad-uploads__file">
                {f.name}
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="ad-uploads__options">
            <label className="ad-check ad-check--lead">
              <input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} />{" "}
              <b>Polish into a clean product photo</b>{" "}
              <small className="ad-muted">(no price stickers or box edges; drawn by AI, so check it against the real figure)</small>
            </label>
            {clean && <CleanPolishOptions polish={polish} onChange={setPolish} official={official} name="uploads" />}
            {clean && worker && !worker.canCleanPhotos && (
              <div className="ad-uploads__warn">
                {worker.label} cannot make clean photos yet: run <code>npm run clean-photo:setup</code> in the Gleamshelf folder there, then
                restart <code>npm run worker</code>. Until then the usual photos are made.
              </div>
            )}
            <label className="ad-check">
              <input type="checkbox" checked={official} onChange={(e) => setOfficial(e.target.checked)} /> Find the maker's official photos
              online to use in the shop{" "}
              <small className="ad-muted">(from the maker's own website; offered beside your photo to choose)</small>
            </label>
            <label className="ad-check">
              <input type="radio" name="up-mode" checked={mode === "product"} onChange={() => setMode("product")} /> Keep the whole box{" "}
              <small className="ad-muted">(recommended: every detail on the cover stays)</small>
            </label>
            <label className="ad-check">
              <input type="radio" name="up-mode" checked={mode === "character"} onChange={() => setMode("character")} /> Only the character
              on the cover
            </label>
            <label className="ad-check">
              <input type="checkbox" checked={enlarge} onChange={(e) => setEnlarge(e.target.checked)} /> Make the picture sharper and bigger{" "}
              <small className="ad-muted">(best quality, takes longer)</small>
            </label>
          </div>
          <div className="ad-imports__actions">
            <button type="button" className="sh-btn" onClick={send} disabled={sending || preparing}>
              {sending ? "Sending…" : `Send ${files.length} photo${files.length === 1 ? "" : "s"} to the photo computer`}
            </button>
            <button
              type="button"
              className="sh-btn sh-btn--ghost"
              onClick={() => {
                setFiles([]);
                setUnreadable([]);
              }}
              disabled={sending}
            >
              Clear
            </button>
          </div>
        </>
      )}

      {recent.length > 0 && (
        <div className="ad-uploads__jobs">
          <div className="ad-label">Photos sent{active ? " (updates by itself)" : ""}</div>
          {anyWaiting && worker && (
            <div className="ad-muted ad-sm" style={{ marginBottom: 6 }}>
              What happens next: the photo computer takes these one at a time (about 3 minutes each). When one is done, its draft appears
              under <b>To review</b> below: check it, choose its photos, type the price and stock, then <b>Add to the shop</b>.
            </div>
          )}
          {recent.map((j) => (
            <div key={j.id} className={`ad-uploads__job is-${j.status}`}>
              <span className="ad-uploads__name">{j.draftTitle ?? j.fileName}</span>
              {j.status === "running" ? (
                <JobProgress progress={j.progress} step={j.step} startedAt={j.startedAt} />
              ) : (
                <span
                  className={`sh-chip ad-photoq__chip is-${j.status === "done" ? "done" : j.status === "failed" ? "failed" : j.status === "queued" && !worker ? "failed" : ""}`}
                >
                  {j.status === "queued" ? waitingLabel(j) : LABEL[j.status]}
                </span>
              )}
              {quietFor(j) > QUIET_MS && (
                <span className="ad-sm" style={{ color: "var(--gold)" }}>
                  No word from the photo computer for {Math.round(quietFor(j) / 60_000)} min. If it stopped, this photo goes back in line
                  within an hour.
                </span>
              )}
              {j.status === "done" && j.draftStatus && j.draftStatus !== "draft" && (
                <span className="ad-muted ad-sm">{j.draftStatus === "added" ? "added to the shop" : "rejected"}</span>
              )}
              {j.status === "done" && j.alreadyInShop && (
                <span className="sh-chip ad-photoq__chip is-running" title={j.alreadyInShop}>
                  Already in the shop?
                </span>
              )}
              {j.status === "done" && j.draftId && j.draftStatus === "draft" && (
                <button
                  type="button"
                  className="sh-btn ad-btn-sm"
                  onClick={() => document.getElementById(`draft-${j.draftId}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                >
                  Review draft ↓
                </button>
              )}
              {j.status === "failed" && (
                <span className="ad-sm" style={{ color: "var(--red)" }}>
                  {j.error}
                </span>
              )}
              {j.status === "queued" && (
                <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => act(j.id, "cancel")}>
                  Cancel
                </button>
              )}
              {j.status === "failed" && (
                <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => act(j.id, "retry")}>
                  Try again
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
