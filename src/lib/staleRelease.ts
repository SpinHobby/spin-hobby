// A tab left open across a release asks for the old release's files (/assets/build/<name>-<hash>.js), which are gone: the page
// that should open throws instead. Reloading once fetches the new release and fixes it. A note in sessionStorage keeps that to one
// reload: if the page fails the same way right after, the error screen (src/ErrorScreen.tsx) shows instead of reloading in a loop.

const KEY = "spinhobby-reloaded-for-release";
// a reload this recent means the new page failed too; after this long, a later release in the same tab may reload again
const WINDOW_MS = 60_000;

let reloading = false;

/** Whether the page is already reloading (so nothing else should show an error or report one meanwhile). */
export const isReloading = () => reloading;

/** True for an error from a page's code failing to download (in any browser), as happens after a release. */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /dynamically imported module|Importing a module script failed|Unable to preload CSS|error loading dynamically imported/i.test(
    message,
  );
}

/** Reloads the page unless it already did so in the last minute. Returns whether it is reloading. */
export function reloadOnce(): boolean {
  if (reloading) return true;
  // offline, the download failed for lack of signal, not a release: a reload would only swap our card (with the support email)
  // for the browser's own offline page. The card's Reload button works once the shopper is back online.
  if (navigator.onLine === false) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY));
    if (last && Date.now() - last < WINDOW_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false; // storage blocked: no way to tell a second failure from the first, so never reload on our own
  }
  reloading = true;
  window.location.reload();
  return true;
}

/** Vite's signal that a page's code or styles failed to download (built site only): reload once instead of failing. */
export function recoverFromStaleRelease() {
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadOnce()) event.preventDefault();
  });
}
