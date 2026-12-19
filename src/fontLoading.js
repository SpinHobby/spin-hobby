// Flag "fontLoading" (src/features.ts, scripts/font-loading.mjs): shared by the build, which writes these characters' font rules into
// every page's head, and by the app, which asks for their files early on the home page. Plain JavaScript so the build can read it.

/** Japanese characters of the shop's own words drawn in the display face (M PLUS Rounded 1c 700): the arrow of the home page's
 *  promotion titles and the pre-order row's 予約受付中 (src/v3/storefront/Storefront.tsx). Only a matter of speed: a character left
 *  out here still shows, its rule then comes with japanese.css. */
export const OWN_WORDS = { family: "M PLUS Rounded 1c", weight: "700", text: "→予約受付中" };

/**
 * The home page asks for its own words' font files (four small ones) as soon as its code runs, after the first paint, so they are in
 * before the rows that draw them: arriving afterwards, each would make the browser lay the whole page out again. Not in the page's
 * head, where they would hold up its first paint on a slow phone connection, and not on other pages, which do not draw them.
 */
export function askForOwnWords(fonts = globalThis.document?.fonts) {
  fonts?.load(`${OWN_WORDS.weight} 1em "${OWN_WORDS.family}"`, OWN_WORDS.text).catch(() => {
    // a font that fails to load is drawn in the next font of the list, as before
  });
}
