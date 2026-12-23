// The hosting rules scripts/generate-seo.mjs adds to dist/_redirects (Netlify), as pure functions so they can be tested
// (scripts/seo-rules.test.mjs, run by `npm run test:seo`).

const START = "# Written by scripts/generate-seo.mjs: product addresses and not-found pages (see scripts/seo-rules.mjs).";
const END = "# End of the rules written by scripts/generate-seo.mjs.";

/**
 * The rules, in order. Netlify applies a rule that isn't forced ("!") only when no file answers the address, so every prebuilt
 * page is served as it is, and these only decide what happens to addresses without one:
 *   1. /product/<id> and /product/<id>/<anything>  →  301 to the product's one address (/product/<id>/<slug>). A link without the
 *      name, or with an old name, moves to the page search engines know instead of being a duplicate of it.
 *   2. /series/* and /category/*  →  404.html with status 404: a series or category that had no page at build time. Only when the
 *      build has products (series come from them) or categories: a build that could not read the API must not answer 404 for all.
 * Product addresses with no page and no rule (a product added after the last build, or an id that never existed) are left to the
 * catch-all, so they get the app with status 200: a new product must not answer "not found" to Google, Merchant Center and
 * link previews for the hours until the next build. The app says "This product isn't available" for an id that doesn't exist.
 * Other addresses (/figures, /events, /account …) also go to the app through the catch-all.
 * @param {{ id: string }[]} products
 * @param {unknown[]} categories
 * @param {(p: any) => string} pathOf the product's one address
 * @returns {string[]}
 */
export function notFoundRules(products, categories, pathOf) {
  const rules = [];
  for (const p of products) {
    const to = pathOf(p);
    for (const id of new Set([p.id.toLowerCase(), p.id])) {
      const from = `/product/${encodeURIComponent(id)}`;
      rules.push(`${from}  ${to}  301`, `${from}/*  ${to}  301`);
    }
  }
  if (products.length > 0) rules.push("/series/*  /404.html  404");
  if (categories.length > 0) rules.push("/category/*  /404.html  404");
  return rules;
}

/**
 * The text of _redirects with the rules in it: before its catch-all line ("/*  /app.html  200"), or at the end without one. A block
 * written by an earlier run is taken out first, so running the step twice doesn't add the rules twice. No rules, no block.
 * @param {string} text
 * @param {string[]} rules
 * @returns {string}
 */
export function withRules(text, rules) {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf(START);
  if (start !== -1) {
    const end = lines.indexOf(END, start);
    lines.splice(start, (end === -1 ? lines.length : end + 1) - start);
  }
  if (rules.length > 0) {
    const catchAll = lines.findIndex((l) => /^\/\*\s/.test(l.trim()));
    const block = [START, ...rules, END];
    if (catchAll === -1) lines.push(...block);
    else lines.splice(catchAll, 0, ...block);
  }
  return lines.join("\n");
}
