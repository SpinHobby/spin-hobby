/** What condition.js decides about an item (see the rules there). */
export interface ItemCondition {
  /** Google Merchant Center's value: "refurbished" is never derived. */
  condition: "new" | "used";
  isNew: boolean;
  /** A short label for copy: "New", "Open box", "No box", "Box damaged", "Used", "Junk / damaged". */
  label: string;
  /** Which rule caught the item (null when new). */
  rule: string | null;
  /** The words in the item's own text that triggered the rule (null when new, or when staff chose the condition). */
  matched: string | null;
  /** The schema.org itemCondition URL for structured data. */
  schema: string;
}

export function itemCondition(p: {
  condition?: string | null;
  boxCondition?: string | null;
  name?: string | null;
  category?: string | null;
  categoryPath?: string | null;
  description?: string | null;
}): ItemCondition;

/** The rules themselves, first match first, for the test that holds them to google-rules.json. */
export const CONDITION_RULES: { rule: string; label: string; field: "condition" | "boxCondition"; stored: string[]; pattern: RegExp }[];
