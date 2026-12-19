// Flag "fontLoading" (src/features.ts, scripts/font-loading.mjs): which font files the app asks for once the page has first painted.
// Shared by the build, which writes the rules of the home page's own Japanese words into every page's head. Plain JavaScript so the
// build can read it.

/** The faces every page's first screen draws with: Plus Jakarta Sans at each weight the stylesheets use (one file for all) and
 *  M PLUS Rounded 1c 700, Latin range only. Asked for just after the first paint, so they are in before the page is drawn in full
 *  instead of arriving after it and making the browser lay it all out again; not in the page's head, where on a slow phone
 *  connection they would hold back the first paint. */
export const FIRST_SCREEN = [
  ["Plus Jakarta Sans", "400"],
  ["Plus Jakarta Sans", "500"],
  ["Plus Jakarta Sans", "600"],
  ["Plus Jakarta Sans", "700"],
  ["Plus Jakarta Sans", "800"],
  ["M PLUS Rounded 1c", "700"],
];

/** Japanese characters of the shop's own words drawn in the display face (M PLUS Rounded 1c 700): the arrow of the home page's
 *  promotion titles and the pre-order row's 予約受付中 (src/v3/storefront/Storefront.tsx). Their rules are in every page's head and
 *  the home page asks for their four small files with the first screen's. Only a matter of speed: a character left out here still
 *  shows, its rule then comes with japanese.css. */
export const OWN_WORDS = { family: "M PLUS Rounded 1c", weight: "700", text: "→予約受付中" };

/** Whether a face's character range is Google's Latin one (it starts with U+0000-00FF). Every Japanese range of M PLUS Rounded 1c
 *  also lists some Latin characters, so asking the browser for "the face of this text" would fetch a Japanese file too. */
export const isLatin = (face) =>
  face.unicodeRange.split(",").some((r) => {
    const [a, z = a] = r.trim().replace(/^U\+/i, "").split("-");
    return parseInt(a, 16) === 0 && parseInt(z, 16) >= 0xff;
  });

const quiet = () => {
  // a font that fails to load is drawn in the next font of the list, as before
};

/** Asks for the first screen's font files, and on the home page for its own words' too (CSS Font Loading API). */
export function askForFonts(home, fonts = globalThis.document?.fonts) {
  if (!fonts) return;
  for (const face of fonts)
    if (FIRST_SCREEN.some(([family, weight]) => family === face.family.replace(/"/g, "") && weight === face.weight) && isLatin(face))
      face.load().catch(quiet);
  if (home) fonts.load(`${OWN_WORDS.weight} 1em "${OWN_WORDS.family}"`, OWN_WORDS.text).catch(quiet);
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
