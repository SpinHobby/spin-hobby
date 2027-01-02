import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { shopDay } from "./shopTime";

/** What GET /admin/catalog-health returns (the server's catalog-health.ts). Money is in cents. */
export type ProblemKey =
  "noPhoto" | "onePhoto" | "noDescription" | "noSeries" | "noCategory" | "noMenuSection" | "zeroPrice" | "misspelling";

/** What keeps items from doing well on Google Shopping: `google.problems`, which an API released before them does not send. */
export type GoogleProblemKey = "noBarcode" | "badBarcode" | "noMaker" | "valuableThin" | "conditionGuess";
export type AnyProblemKey = ProblemKey | GoogleProblemKey;

export type Confidence = "exact" | "starts" | "near";

export interface HealthItem {
  id: string;
  name: string;
  category: string | null;
  series: string | null;
  priceCents: number;
  units: number;
  valueCents: number;
  photos: number;
  source: string;
  descriptionIssue?: "none" | "code" | "short";
  nameSays?: string | null;
  suggestion?: { id: string; name: string; confidence: Confidence } | null;
  misspellings?: { field: "name" | "category"; word: string; suggestion: string; corrected: string }[];
  /** badBarcode */
  barcode?: string;
  barcodeIssue?: "notBarcode" | "checkDigit";
  /** valuableThin */
  thin?: ("photos" | "description")[];
  descriptionLength?: number;
  /** conditionGuess: what Google is told, the words it comes from, and the field that settles it. */
  conditionGuess?: { label: string; matched: string; field: "condition" | "boxCondition" };
}

export interface HealthProblem {
  key: AnyProblemKey;
  /** `shop`: the shop's own data, fixed in the admin. `square`: Square owns it, so it is a to-do list for Square. */
  owner: "shop" | "square";
  count: number;
  units: number;
  valueCents: number;
  items: HealthItem[];
}

export interface CatalogHealth {
  success: true;
  products: number;
  units: number;
  valueCents: number;
  problems: HealthProblem[];
  google?: GoogleHealth;
}

/** How the for-sale items do on Google Shopping. An item with neither a photo nor a price is in `noPhoto`, `noPrice` and `neither`. */
export interface GoogleHealth {
  reach: number;
  leftOut: number;
  noPhoto: number;
  noPrice: number;
  neither: number;
  withoutBarcode: number;
  problems: HealthProblem[];
}

export const CATALOG_HEALTH_KEY = ["admin", "catalog-health"];

/** The report; refreshed with `queryClient.invalidateQueries({ queryKey: CATALOG_HEALTH_KEY })` after a fix. */
export function useCatalogHealth() {
  return useQuery({ queryKey: CATALOG_HEALTH_KEY, queryFn: () => api<CatalogHealth>("/admin/catalog-health") });
}

/** The name of each problem, and what it costs the shop, as staff read them. */
export const PROBLEM_TEXT: Record<AnyProblemKey, { label: string; why: string }> = {
  noPhoto: {
    label: "No photo",
    why: "Shoppers rarely buy what they cannot see. Photograph the most valuable first: photos belong to Square, so add them there or in Photos.",
  },
  zeroPrice: {
    label: "Priced $0",
    why: "These show “Ask for price” and cannot be added to the cart. Set the price in Square.",
  },
  noSeries: {
    label: "No series",
    why: "Series pages, “More from this series” and searches by series miss these. Tick the suggestions that are right and accept them; set the others in Products.",
  },
  noMenuSection: {
    label: "In no menu section",
    why: "Not under Figures, Plushies, Cards, Goods or Media, so shoppers browsing the menu never see them. Give them a shop category in Categories.",
  },
  noCategory: {
    label: "No shop category",
    why: "Not in the shop's category tree, so category pages and filters miss them. Categories suggests a category for each.",
  },
  misspelling: {
    label: "Possible misspellings",
    why: "A word in the name or Square category is a letter or two from a known word, so searches can miss the item. These are guesses: check each, then fix the spelling in Square.",
  },
  noDescription: {
    label: "No real description",
    why: "Empty, a code such as “Y”, or under 40 characters. Write one in Square, or draft them in Descriptions.",
  },
  onePhoto: {
    label: "One photo only",
    why: "One photo sells a figure less well than a few angles. Lower priority than items with none.",
  },
  valuableThin: {
    label: "Over $150, too little shown",
    why: "Under 3 photos, or a description under 200 characters. Buyers of expensive pieces look closely, and Google shows fuller listings more. Both belong to Square: add them there, or in Photos and Descriptions.",
  },
  noBarcode: {
    label: "No barcode",
    why: "With a barcode (the JAN on the box) Google knows exactly which product it is and shows it to more people. Worth doing for the most valuable first. Handmade goods and kuji prizes have none, and that is fine: leave those. Type it in the product's JAN code.",
  },
  badBarcode: {
    label: "Barcode not valid",
    why: "A code is stored, but it is not a real barcode or its last digit does not add up, so Google is not sent it. Compare it with the box and correct the product's JAN code.",
  },
  noMaker: {
    label: "No maker",
    why: "Google uses the maker as the brand. Without one it is sent only when the product's name says it. Type the maker in the product's details.",
  },
  conditionGuess: {
    label: "Condition only guessed",
    why: "Google is told these are used because of words in the name, category or description; nobody has set the condition. Look at the piece and its box, then set them in the product's details.",
  },
};

/** The problems this website has words for: one a newer API adds is left out of the screen until the website knows it. */
export const knownProblems = (problems: HealthProblem[] | undefined) => (problems ?? []).filter((p) => p.key in PROBLEM_TEXT);

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-CA")} ${n === 1 ? one : many}`;

/** "3 are left out: 2 have no photo, 2 no price (1 has neither)." */
export function leftOutText(g: GoogleHealth) {
  if (!g.leftOut) return "None is left out.";
  const why = [
    g.noPhoto && `${plural(g.noPhoto, "has", "have")} no photo`,
    g.noPrice && `${plural(g.noPrice, "has", "have")} no price`,
    g.neither && `${plural(g.neither, "of them has", "of them have")} neither`,
  ].filter(Boolean);
  return `${plural(g.leftOut, "is", "are")} left out: ${why.join(", ")}.`;
}

export const barcodeIssueText = (issue: HealthItem["barcodeIssue"]) =>
  issue === "checkDigit" ? "Last digit does not add up" : issue === "notBarcode" ? "Not a barcode" : "";

/** What a valuable item has too little of: "1 photo, 40 characters". */
export const thinText = (i: HealthItem) =>
  [
    i.thin?.includes("photos") && plural(i.photos, "photo", "photos"),
    i.thin?.includes("description") &&
      (i.descriptionLength ? `description of ${plural(i.descriptionLength, "character", "characters")}` : "no description"),
  ]
    .filter(Boolean)
    .join(", ");

export const guessField = (i: HealthItem) => (i.conditionGuess?.field === "boxCondition" ? "Box condition" : "Condition");

export const CONFIDENCE_TEXT: Record<Confidence, { label: string; tone: "good" | "info" | "warn"; hint: string }> = {
  exact: { label: "Sure", tone: "good", hint: "The name says this series" },
  starts: { label: "Likely", tone: "info", hint: "The name starts with this series" },
  near: { label: "Check", tone: "warn", hint: "The name spells it a little differently" },
};

const DESCRIPTION_TEXT = { none: "Empty", code: "A code", short: "Too short" } as const;
export const descriptionText = (issue: HealthItem["descriptionIssue"]) => (issue ? DESCRIPTION_TEXT[issue] : "");

const dollars = (cents: number) => (cents / 100).toFixed(2);
/** One CSV cell: quoted when needed, and text that a spreadsheet would run as a formula (= + - @) starts with an apostrophe. */
const cell = (v: string | number | null | undefined) => {
  const raw = String(v ?? "");
  const s = typeof v === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** A problem's list as CSV, for whoever does the work (the photo list for whoever photographs, the price list for Square...). */
export function problemCsv(problem: HealthProblem) {
  const head = ["Square item id", "Name", "Category", "Series", "Units", "Price", "Stock value", "Photos", "Added in"];
  const extra: Partial<Record<AnyProblemKey, string[]>> = {
    noSeries: ["Name says", "Suggested series", "How sure"],
    noDescription: ["Description is"],
    misspelling: ["In", "Word", "Should be", "Corrected text"],
    badBarcode: ["Barcode", "What is wrong"],
    valuableThin: ["Too little of", "Description characters"],
    conditionGuess: ["Google is told", "Because it says", "To set"],
  };
  const rows: (string | number | null)[][] = [[...head, ...(extra[problem.key] ?? [])]];
  for (const i of problem.items) {
    const base = [
      i.id,
      i.name,
      i.category,
      i.series,
      i.units,
      dollars(i.priceCents),
      dollars(i.valueCents),
      i.photos,
      i.source === "manual" ? "Admin" : "Square",
    ];
    if (problem.key === "noSeries")
      rows.push([...base, i.nameSays ?? "", i.suggestion?.name ?? "", i.suggestion ? CONFIDENCE_TEXT[i.suggestion.confidence].label : ""]);
    else if (problem.key === "noDescription") rows.push([...base, descriptionText(i.descriptionIssue)]);
    else if (problem.key === "misspelling")
      for (const m of i.misspellings ?? []) rows.push([...base, m.field, m.word, m.suggestion, m.corrected]);
    else if (problem.key === "badBarcode") rows.push([...base, i.barcode ?? "", barcodeIssueText(i.barcodeIssue)]);
    else if (problem.key === "valuableThin") rows.push([...base, (i.thin ?? []).join(" and "), i.descriptionLength ?? null]);
    else if (problem.key === "conditionGuess")
      rows.push([...base, i.conditionGuess?.label ?? "", i.conditionGuess?.matched ?? "", guessField(i)]);
    else rows.push(base);
  }
  return rows.map((r) => r.map(cell).join(",")).join("\n");
}

/** Saves a problem's list as a CSV file. */
export function downloadProblemCsv(problem: HealthProblem) {
  // the byte-order mark makes Excel read the file as UTF-8, so names with ×, 【】 or accents open as written
  const blob = new Blob(["\uFEFF", problemCsv(problem)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `spin-hobby-${PROBLEM_TEXT[problem.key].label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${shopDay()}.csv`; // the shop's day: in the evening the UTC date is already tomorrow
  a.click();
  URL.revokeObjectURL(url);
}
