// An item's condition, as search engines and Google Shopping are told it. Plain JavaScript (with condition.d.ts beside it) so the
// build step (scripts/generate-seo.mjs) and the app can both import it: one rule for the product page's structured data, the
// Shopping feed and any copy written about the item.
//
// What staff chose for the item and its box (condition, boxCondition: src/v3/productConditions.ts) comes first. Where they chose nothing,
// or chose "new" or "sealed", the item's own name, shop category and description are read as well: a choice never makes a piece whose own
// text says otherwise new. Reading the text is conservative: any sign that the piece is not sealed new stock makes it "used", because
// telling Google (or a shopper) a used piece is new is a misrepresentation, while the opposite mistake only undersells. The values are
// the ones Google Merchant Center accepts (new, used, refurbished) and their schema.org itemCondition equivalents:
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

// The API has a copy of these rules (spin-hobby-server: src/modules/catalog/item-condition.ts) for the admin's Catalog health report.
// google-rules.json lists the patterns with example names and answers; it is in both repositories, and each side's tests read it.
/**
 * @type {{ rule: string; label: string; schema: string; field: "condition" | "boxCondition"; stored: string[]; pattern: RegExp; text?: (fields: string) => string }[]}
 * First match wins: the most serious first. `stored`: the values of `field` that mean the same as the words in `pattern`.
 */
export const CONDITION_RULES = [
  {
    rule: "junk or damaged",
    label: "Junk / damaged",
    schema: "DamagedCondition",
    field: "condition",
    stored: ["damaged"],
    pattern:
      /\bjunk\b|(?<!\b(no|not|without)\s(\w+\s(or|and)\s)?)\bdamaged?\b|\bbroken\b|\bdefect(ive|s)?\b|\bmissing (a |some )?(part|piece|accessor)/i,
    // damage to the box alone is the next rule's, so the piece itself is not called damaged
    text: (fields) => fields.replace(BOX_DAMAGE, " "),
  },
  {
    rule: "box damaged",
    label: "Box damaged",
    schema: "UsedCondition",
    field: "boxCondition",
    stored: ["damaged"],
    pattern: new RegExp(BOX_DAMAGE.source, "i"),
  },
  {
    rule: "used",
    label: "Used",
    schema: "UsedCondition",
    field: "condition",
    stored: ["used", "like_new"],
    // "used" as a condition, not "can be used as a stand" or "never (been) used"; "used to be / used for display" is displayed
    pattern:
      /\bpre[\s-]?(owned|loved)\b|\bsecond[\s-]?hand\b|\blike[\s-]new\b|中古|\bdisplayed\b|\bused\s+(for|as|in|on)\s+(a\s+)?display\b|\b(was|been|be)\s+on\s+display\b|\bdisplay\s+(item|piece|unit|model|sample)\b|(?<!\b(never|not|hasn't|has not|wasn't)\s(been\s)?)\bused\b(?!\s+(to|for|as|in|with|by|on|at)\b)/i,
  },
  {
    rule: "open box",
    label: "Open box",
    schema: "UsedCondition",
    field: "boxCondition",
    stored: ["opened"],
    pattern: /\bopen(ed)?[\s-]*box(ed)?\b|\bbox[\s-]*opened\b|\bout\s+of\s+(the\s+)?box\b|(?<!\b(never|not|un)\s?)\bopened\b/i,
  },
  {
    rule: "no box",
    label: "No box",
    schema: "UsedCondition",
    field: "boxCondition",
    stored: ["no_box"],
    pattern:
      /\b(no|non|without)[\s-]*(the\s+|its\s+|original\s+)*box(ed)?\b|\bw\/o\s+(the\s+)?box\b|\bbox[\s-]?less\b|\bunboxed\b|\bloose\b|箱なし/i,
  },
];

/** Whether staff chose a value that a rule names, so the text is not read for that field. */
const settled = (field, value) => CONDITION_RULES.some((r) => r.field === field && r.stored.includes(value));

/**
 * The condition of a product, from what staff chose for it and its box, else from its name, shop category (and its full path) and description.
 * @param {{ condition?: string | null; boxCondition?: string | null; name?: string | null; category?: string | null; categoryPath?: string | null; description?: string | null }} p
 * @returns {import("./condition").ItemCondition}
 */
export function itemCondition(p) {
  const fields = [p.name, p.category, p.categoryPath, p.description].filter(Boolean).join("\n");
  for (const r of CONDITION_RULES) {
    const value = p[r.field];
    const found = { condition: "used", isNew: false, label: r.label, rule: r.rule, schema: `https://schema.org/${r.schema}` };
    if (r.stored.includes(value)) return { ...found, matched: null };
    if (settled(r.field, value)) continue;
    const m = r.pattern.exec(r.text ? r.text(fields) : fields);
    if (m) return { ...found, matched: m[0] };
  }
  return { condition: "new", isNew: true, label: "New", rule: null, matched: null, schema: "https://schema.org/NewCondition" };
}
