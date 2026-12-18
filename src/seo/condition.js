// An item's condition, as search engines and Google Shopping are told it. Plain JavaScript (with condition.d.ts beside it) so the
// build step (scripts/generate-seo.mjs) and the app can both import it: one rule for the product page's structured data, the
// Shopping feed and any copy written about the item.
//
// The catalogue has no condition field yet, so the condition is read from the item's own name, shop category and description.
// It is conservative: any sign that the piece is not sealed new stock makes it "used", because telling Google (or a shopper) a
// used piece is new is a misrepresentation, while the opposite mistake only undersells. The values are the ones Google Merchant
// Center accepts (new, used, refurbished) and their schema.org itemCondition equivalents:
//   - junk, damaged, broken, defective, missing parts  → used; schema.org DamagedCondition (Google accepts it in structured data)
//   - used, pre-owned, second-hand                     → used; UsedCondition
//   - open box, opened, box opened                     → used; UsedCondition ("original packaging opened" is Google's definition of used)
//   - no box, non box, without box                     → used; UsedCondition (packaging missing: also Google's "used")
//   - anything else                                    → new;  NewCondition
// "refurbished" is never derived: it means professionally restored, and nothing in the catalogue says that.

/** @type {{ rule: string; label: string; schema: string; pattern: RegExp }[]} First match wins: the most serious first. */
const RULES = [
  {
    rule: "junk or damaged",
    label: "Junk / damaged",
    schema: "DamagedCondition",
    pattern: /\bjunk\b|(?<!\b(no|not|without)\s)\bdamaged?\b|\bbroken\b|\bdefect(ive|s)?\b|\bmissing (a |some )?(part|piece|accessor)/i,
  },
  {
    rule: "used",
    label: "Used",
    schema: "UsedCondition",
    // "used" as a condition, not "can be used as a stand" or "never used"
    pattern: /\bpre[\s-]?owned\b|\bsecond[\s-]?hand\b|(?<!\bnever\s)\bused\b(?!\s+(to|for|as|in|with|by|on|at)\b)/i,
  },
  {
    rule: "open box",
    label: "Open box",
    schema: "UsedCondition",
    pattern: /\bopen(ed)?[\s-]*box(ed)?\b|\bbox[\s-]*opened\b|(?<!\b(never|not)\s)\bopened\b/i,
  },
  { rule: "no box", label: "No box", schema: "UsedCondition", pattern: /\b(no|non|without)[\s-]*box(ed)?\b|\bboxless\b|\bunboxed\b/i },
];

/**
 * The condition of a product, from its name, shop category (and its full path) and description.
 * @param {{ name?: string | null; category?: string | null; categoryPath?: string | null; description?: string | null }} p
 * @returns {import("./condition").ItemCondition}
 */
export function itemCondition(p) {
  const fields = [p.name, p.category, p.categoryPath, p.description].filter(Boolean).join("\n");
  for (const r of RULES) {
    const m = r.pattern.exec(fields);
    if (m)
      return { condition: "used", isNew: false, label: r.label, rule: r.rule, matched: m[0], schema: `https://schema.org/${r.schema}` };
  }
  return { condition: "new", isNew: true, label: "New", rule: null, matched: null, schema: "https://schema.org/NewCondition" };
}
