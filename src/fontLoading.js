// Flag "fontLoading" (src/features.ts, scripts/font-loading.mjs): once the page has first painted, the app turns its font rules on
// and asks for the font files its first screen draws with. Shared by the build, which writes the rules of the home page's own Japanese
// words into every page's head. Plain JavaScript so the build can read it.

/** Japanese characters of the shop's own words drawn in the display face (M PLUS Rounded 1c 700): the arrow of the home page's
 *  promotion titles and the pre-order row's 予約受付中 (src/v3/storefront/Storefront.tsx). Their rules are in every page's head and
 *  the home page asks for their four small files with the first screen's. Only a matter of speed: a character left out here still
 *  shows, its rule then comes with japanese.css. */
export const OWN_WORDS = { family: "M PLUS Rounded 1c", weight: "700", text: "→予約受付中" };

/** The page's font rules as the build writes them: japanese.css, then the page's own <style>, which also lists the first screen's
 *  files (data-first-screen) and the home page's own words' files (data-home). Both wait (media="print") for the app. A product
 *  page also names the files of its title's Japanese characters (<meta name="font-files">, scripts/generate-seo.mjs). */
export const FONT_RULES = ["font-rules-japanese", "font-rules"];

/**
 * Asks for the first screen's font files (and the home page's own words' files, a product page's title's), then turns the font rules
 * on. Nothing of this
 * is fetched before the first paint: on a slow phone connection a font file then holds that paint back. Asked for together now, they
 * are in before the page is drawn in full, instead of each arriving after it and making the browser lay the whole page out again.
 */
export function turnOnFonts(home, doc = globalThis.document) {
  const rules = doc?.getElementById(FONT_RULES[1]);
  if (!rules) return;
  const page = doc.querySelector('meta[name="font-files"]')?.getAttribute("content");
  const files = [rules.dataset.firstScreen, home ? rules.dataset.home : "", page].join(" ").split(" ").filter(Boolean);
  for (const href of files) {
    const link = doc.createElement("link");
    Object.assign(link, { rel: "preload", as: "font", type: "font/woff2", crossOrigin: "anonymous", href });
    doc.head.appendChild(link);
  }
  for (const id of FONT_RULES) {
    const el = doc.getElementById(id);
    if (el) el.media = "all";
  }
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
