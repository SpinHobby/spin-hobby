import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { shopDay } from "./shopTime";

/** What GET /admin/catalog-health returns (the server's catalog-health.ts). Money is in cents. */
export type ProblemKey =
  "noPhoto" | "onePhoto" | "noDescription" | "noSeries" | "noCategory" | "noMenuSection" | "zeroPrice" | "misspelling";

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
}

export interface HealthProblem {
  key: ProblemKey;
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
}

export const CATALOG_HEALTH_KEY = ["admin", "catalog-health"];

/** The report; refreshed with `queryClient.invalidateQueries({ queryKey: CATALOG_HEALTH_KEY })` after a fix. */
export function useCatalogHealth() {
  return useQuery({ queryKey: CATALOG_HEALTH_KEY, queryFn: () => api<CatalogHealth>("/admin/catalog-health") });
}

/** The name of each problem, and what it costs the shop, as staff read them. */
export const PROBLEM_TEXT: Record<ProblemKey, { label: string; why: string }> = {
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
};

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
  const extra: Partial<Record<ProblemKey, string[]>> = {
    noSeries: ["Name says", "Suggested series", "How sure"],
    noDescription: ["Description is"],
    misspelling: ["In", "Word", "Should be", "Corrected text"],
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
