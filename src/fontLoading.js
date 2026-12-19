// Flag "fontLoading" (src/features.ts, scripts/font-loading.mjs): the app turns the page's font rules on and asks for the font files
// its first screen draws with, on a product page at once and elsewhere just after the first paint (a built product page whose title
// has Japanese turns its rules on itself, earlier).
// Shared by the build, which writes the rules of the home page's own Japanese words into every page's head. Plain JavaScript so the
// build can read it.

/** Japanese characters of the shop's own words drawn in the display face (M PLUS Rounded 1c 700): the arrow of the home page's
 *  promotion titles and the pre-order row's 予約受付中 (src/v3/storefront/Storefront.tsx). Their rules are in every page's head and
 *  the home page asks for their four small files with the first screen's. Only a matter of speed: a character left out here still
 *  shows, its rule then comes with japanese.css. */
export const OWN_WORDS = { family: "M PLUS Rounded 1c", weight: "700", text: "→予約受付中" };

/** The page's font rules as the build writes them: japanese.css, then the page's own <style>, which also lists the first screen's
 *  files (data-first-screen) and the home page's own words' files (data-home). Both wait (media="print") for the app, except on a
 *  product page whose title has Japanese (titleFonts in scripts/font-loading.mjs). */
export const FONT_RULES = ["font-rules-japanese", "font-rules"];

/**
 * Asks for the first screen's font files (and the home page's own words' files) together, then turns the font rules on. Nothing to
 * do where the rules are on already. With `wait`, the rules go on only once every one of those files has arrived (or failed): the
 * page then swaps to all of them in one layout instead of one layout per file as each arrives. Without it (a product page, whose
 * title's files the browser can only ask for once the rules are on) at once, and the page swaps as each file arrives.
 */
export function turnOnFonts(home, doc = globalThis.document, wait = false) {
  const rules = doc?.getElementById(FONT_RULES[1]);
  if (!rules || rules.media === "all") return;
  const files = [rules.dataset.firstScreen, home ? rules.dataset.home : ""].join(" ").split(" ").filter(Boolean);
  const on = () => {
    for (const id of FONT_RULES) {
      const el = doc.getElementById(id);
      if (el) el.media = "all";
    }
  };
  let left = files.length;
  const arrived = () => --left === 0 && on();
  for (const href of files) {
    const link = doc.createElement("link");
    Object.assign(link, { rel: "preload", as: "font", type: "font/woff2", crossOrigin: "anonymous", href });
    if (wait) link.onload = link.onerror = arrived;
    doc.head.appendChild(link);
  }
  if (!wait || !files.length) on();
}

/**
 * When the app turns the fonts on (src/index.tsx): on a product page at once, elsewhere just after the first paint. A product page
 * the build did not make (a product listed since the last release gets the bare app) is first painted by the app itself, with its
 * title, so the rules must be on before then for the browser to ask for the title's files as early as it did with Google's
 * stylesheet. Everywhere else waiting keeps font files from competing with the app's own for the first paint on a slow connection.
 */
export function startFonts(path, doc = globalThis.document, Observer = globalThis.PerformanceObserver) {
  const home = path === "/";
  if (path.startsWith("/product/")) return turnOnFonts(home, doc);
  afterFirstPaint(() => turnOnFonts(home, doc, true), Observer);
}

/** Runs `then` once the page has first painted (at once where the browser cannot say). */
export function afterFirstPaint(then, Observer = globalThis.PerformanceObserver) {
  if (!Observer?.supportedEntryTypes?.includes("paint")) return then();
  const observer = new Observer((list) => {
    if (!list.getEntriesByName("first-contentful-paint").length) return;
    observer.disconnect();
    then();
  });
  observer.observe({ type: "paint", buffered: true });
}
