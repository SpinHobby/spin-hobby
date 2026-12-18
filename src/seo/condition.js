// An item's condition, as search engines and Google Shopping are told it. Plain JavaScript (with condition.d.ts beside it) so the
// build step (scripts/generate-seo.mjs) and the app can both import it: one rule for the product page's structured data, the
// Shopping feed and any copy written about the item.
//
// The catalogue has no condition field yet, so the condition is read from the item's own name, shop category and description.
// It is conservative: any sign that the piece is not sealed new stock makes it "used", because telling Google (or a shopper) a
// used piece is new is a misrepresentation, while the opposite mistake only undersells. The values are the ones Google Merchant
// Center accepts (new, used, refurbished) and their schema.org itemCondition equivalents:
//   - junk, damaged, broken, defective, missing parts  → used; schema.org DamagedCondition (Google accepts it in structured data)
//   - box damaged, dented, crushed, torn or worn       → used; UsedCondition (the piece may be fine, but Google's "new" means
//                                                        original, undamaged packaging, so a damaged box is never sent as new)
//   - used, pre-owned, second-hand, pre-loved, like new, displayed, 中古 → used; UsedCondition
//   - open box, opened, out of box                     → used; UsedCondition ("original packaging opened" is Google's definition of used)
//   - no box, without (the) box, w/o box, box-less, loose, 箱なし → used; UsedCondition (packaging missing: also Google's "used")
//   - anything else                                    → new;  NewCondition
// Negations stay new: "never used", "not been used", "never opened", "no damage", "box is not damaged".
// "refurbished" is never derived: it means professionally restored, and nothing in the catalogue says that.

// Packaging damage: "box damaged", "damaged box", "the box is dented", "damage on the box", "box has some wear".
const BOX = String.raw`(?:outer\s+)?(?:box(?:es)?|packag\w*|case)`;
const HARM = String.raw`(?<!\b(?:no|not|without)\s)(?:damage[ds]?|dent(?:ed|s)?|crush(?:ed)?|torn|tears?|scuff(?:ed|s)?|wear|worn|creas(?:ed|es?))`;
const BOX_DAMAGE = new RegExp(String.raw`\b${BOX}\b[^.\n]{0,25}?\b${HARM}\b|\b${HARM}\s+(?:(?:on|to)\s+)?(?:the\s+|its\s+)?${BOX}\b`, "gi");

/**
 * @type {{ rule: string; label: string; schema: string; pattern: RegExp; text?: (fields: string) => string }[]}
 * First match wins: the most serious first.
 */
const RULES = [
  {
    rule: "junk or damaged",
    label: "Junk / damaged",
    schema: "DamagedCondition",
    pattern:
      /\bjunk\b|(?<!\b(no|not|without)\s(\w+\s(or|and)\s)?)\bdamaged?\b|\bbroken\b|\bdefect(ive|s)?\b|\bmissing (a |some )?(part|piece|accessor)/i,
    // damage to the box alone is the next rule's, so the piece itself is not called damaged
    text: (fields) => fields.replace(BOX_DAMAGE, " "),
  },
  { rule: "box damaged", label: "Box damaged", schema: "UsedCondition", pattern: new RegExp(BOX_DAMAGE.source, "i") },
  {
    rule: "used",
    label: "Used",
    schema: "UsedCondition",
    // "used" as a condition, not "can be used as a stand" or "never (been) used"; "used to be / used for display" is displayed
    pattern:
      /\bpre[\s-]?(owned|loved)\b|\bsecond[\s-]?hand\b|\blike[\s-]new\b|中古|\bdisplayed\b|\bused\s+(for|as|in|on)\s+(a\s+)?display\b|\b(was|been|be)\s+on\s+display\b|\bdisplay\s+(item|piece|unit|model|sample)\b|(?<!\b(never|not|hasn't|has not|wasn't)\s(been\s)?)\bused\b(?!\s+(to|for|as|in|with|by|on|at)\b)/i,
  },
  {
    rule: "open box",
    label: "Open box",
    schema: "UsedCondition",
    pattern: /\bopen(ed)?[\s-]*box(ed)?\b|\bbox[\s-]*opened\b|\bout\s+of\s+(the\s+)?box\b|(?<!\b(never|not|un)\s?)\bopened\b/i,
  },
  {
    rule: "no box",
    label: "No box",
    schema: "UsedCondition",
    pattern:
      /\b(no|non|without)[\s-]*(the\s+|its\s+|original\s+)*box(ed)?\b|\bw\/o\s+(the\s+)?box\b|\bbox[\s-]?less\b|\bunboxed\b|\bloose\b|箱なし/i,
  },
];

/**
 * The condition of a product, from its name, shop category (and its full path) and description.
 * @param {{ name?: string | null; category?: string | null; categoryPath?: string | null; description?: string | null }} p
 * @returns {import("./condition").ItemCondition}
 */
export function itemCondition(p) {
  const fields = [p.name, p.category, p.categoryPath, p.description].filter(Boolean).join("\n");
  for (const r of RULES) {
    const m = r.pattern.exec(r.text ? r.text(fields) : fields);
    if (m)
      return { condition: "used", isNew: false, label: r.label, rule: r.rule, matched: m[0], schema: `https://schema.org/${r.schema}` };
  }
  return { condition: "new", isNew: true, label: "New", rule: null, matched: null, schema: "https://schema.org/NewCondition" };
}
