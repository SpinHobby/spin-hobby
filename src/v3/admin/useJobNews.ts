import { useEffect, useRef } from "react";
import { api } from "../../lib/api";
import { inUse, watchInUse } from "./inUse";

/** The longest one wait at the server lasts. A wait that ends without news is also the slow look described below. */
const WAIT_SECONDS = 200;
/** The least time from one load of the list to the next: jobs that end quickly, one after another, are shown together. */
const LOAD_GAP = 5_000;

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      window.clearTimeout(timer);
      resolve();
    });
  });

/**
 * Keeps a list of the photo computer's jobs up to date while `active` (something is queued or being worked on), without asking for the list
 * on a timer: the window being used waits at the server (GET /admin/job-news, which reads nothing from the database while it waits) and
 * calls `load` when there is news. A finished or failed job is told at once, and shown at most `LOAD_GAP` later; progress at
 * most once every `every` ms.
 *
 * A wait that ends without news loads the list too: whether the photo computer is still on, and a job taken back from one that vanished,
 * are not told as news. A window that is not in use waits for nothing and loads once on coming back. An older server, or one that cannot be
 * reached, is asked for the list every `every` ms instead.
 */
export function useJobNews(
  kind: "photos" | "descriptions" | "listings",
  load: () => Promise<void>,
  { active, every }: { active: boolean; every: number },
) {
  // read when a wait starts, so a new pace does not cut short the wait that is under way
  const pace = useRef(every);
  useEffect(() => {
    pace.current = every;
  }, [every]);

  useEffect(() => {
    if (!active) return;
    let stop: AbortController | null = null;

    const follow = async (signal: AbortSignal, cameBack: boolean) => {
      let since: number | null = null;
      // a window that was away has an old list, so its first load does not wait for the gap
      let loadedAt = cameBack ? 0 : Date.now();
      while (!signal.aborted) {
        const quiet = Math.max(0, Math.ceil((loadedAt + pace.current - Date.now()) / 1000));
        const shown: string = since === null ? "" : `&since=${since}&seconds=${WAIT_SECONDS}&quiet=${quiet}`;
        try {
          const { version }: { version: number } = await api(`/admin/job-news?kind=${kind}${shown}`, { signal, unwatched: true });
          const first = since === null;
          since = version;
          // the first answer only says where to wait from: the list was loaded just now, unless this window was away
          if (first && !cameBack) continue;
        } catch {
          if (signal.aborted) return;
          await pause(pace.current, signal);
        }
        // news that arrives during this pause is not lost: this load shows it, and the next wait starts from `since`
        const early = loadedAt + LOAD_GAP - Date.now();
        if (early > 0) await pause(early, signal);
        if (signal.aborted) return;
        loadedAt = Date.now();
        await load();
      }
    };
    const start = (cameBack: boolean) => {
      stop = new AbortController();
      void follow(stop.signal, cameBack);
    };

    if (inUse()) start(false);
    const unwatch = watchInUse((using) => {
      if (using) start(true);
      else stop?.abort();
    });
    return () => {
      unwatch();
      stop?.abort();
    };
  }, [kind, load, active]);
}
