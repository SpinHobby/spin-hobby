// What Admin > Audit > Receipts gets from the API, and the small helpers its screens share.

export type ReceiptView = "attention" | "all" | "confirmed" | "excluded" | "duplicates" | "gst_number" | "file_problem";

export interface ReceiptEntry {
  id: string;
  /** "R-0012" */
  label: string;
  status: "to_review" | "confirmed" | "excluded";
  excludeReason: string | null;
  docType: string | null;
  vendor: string | null;
  receiptDate: string | null;
  currency: string | null;
  totalCents: number | null;
  gstCents: number | null;
  otherTaxCents: number | null;
  cadTotalCents: number | null;
  paymentMethod: string | null;
  category: string | null;
  isRefund: boolean;
  businessPercent: number;
  gstNumber: string | null;
  reference: string | null;
  note: string | null;
  readStatus: "waiting" | "reading" | "read" | "failed" | "off";
  readError: string | null;
  receiptCount: number | null;
  version: number;
  addedAt: string;
  file: {
    name: string;
    mimeType: string;
    bytes: number;
    /** As last seen in Google Drive. */
    state: "ok" | "missing" | "changed";
    driveUrl: string;
  };
  missing: string[];
  warnings: string[];
  claim: { totalCents: number; gstCents: number; gstCountedCents: number; amountCents: number } | null;
  duplicates: { id: string; label: string; vendor: string | null; receiptDate: string | null }[];
}
export interface ReadValue {
  value: string | number | null;
  level: "high" | "medium" | "low";
  note?: string;
  options?: string[];
}
export interface ReceiptDetail extends ReceiptEntry {
  reading: { model: string; pages: number; textLayer: boolean; receiptCount: number; fields: Record<string, ReadValue | undefined> } | null;
  history: { actor: string; action: string; changes: Record<string, unknown>; at: string }[];
  sameFile: { id: string; label: string }[];
}

export interface SummaryLine {
  key: string;
  line: string;
  label: string;
  group: string;
  claimPercent: number;
  count: number;
  totalCents: number;
  gstCents: number;
  amountCents: number;
}
export interface ReceiptList {
  counts: Record<ReceiptView, number>;
  total: number;
  offset: number;
  pageSize: number;
  receipts: ReceiptEntry[];
  ids: string[];
  undated: number;
  reading: number;
  summary: {
    lines: SummaryLine[];
    confirmed: number;
    toReview: number;
    costsCents: number;
    equipmentCents: number;
    gstBackCents: number;
    incomeCents: number;
    gstCollectedCents: number;
  };
}
export interface GstSettings {
  registered: boolean;
  from: string | null;
  method: "regular" | "quick";
}
interface Choice {
  key: string;
  label: string;
}
export interface ReceiptCategory extends Choice {
  line: string;
  hint: string;
  group: string;
  claimPercent: number;
}
export interface ReceiptReader {
  id: string;
  label: string;
  lastSeenAt: string | null;
  online: boolean;
}
/** What one look through the Drive folder did. */
export interface FolderLook {
  added: { id: string; label: string }[];
  copies: { name: string; label: string }[];
  refused: { name: string; reason: string }[];
  /** New files it had no time for: look again. */
  left: number;
}
export interface ReceiptSetup {
  today: string;
  categories: ReceiptCategory[];
  paymentMethods: Choice[];
  docTypes: Choice[];
  gst: GstSettings;
  years: number[];
  drive: {
    connected: boolean;
    folderUrl: string | null;
    files: number;
    /** When a look through the folder was last finished. */
    checkedAt: string | null;
    /** The shop's Google account the folder is shared with; `badKey`: there is a key, but it can't be read. */
    account: { email: string | null; badKey: boolean };
  };
  maxBytes: number;
  readers: ReceiptReader[];
}

export const RECEIPTS = "/admin/audit/receipts";
export const RECEIPTS_KEY = ["admin", "receipts"] as const;

/** "2026-03-04" as "Mar 4, 2026": the day on the paper, the same in every time zone. */
export const paperDay = (day: string | null) =>
  day ? new Date(`${day}T00:00:00Z`).toLocaleDateString("en-CA", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }) : "";

/** An amount as written on the paper: dollars plainly, any other currency with its letters. */
export const paperMoney = (cents: number | null, currency: string | null) =>
  cents === null ? "" : `${currency && currency !== "CAD" ? `${currency} ` : "$"}${(cents / 100).toFixed(2)}`;

export const centsText = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

/** What a person typed ("1,234.5", "$12") in cents; undefined when it is not an amount. */
export function centsOf(text: string): number | null | undefined {
  const s = text.replace(/[$\s]/g, "").replace(/,(?=\d{3}(\D|$))/g, "");
  if (!s) return null;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return undefined;
  const [whole, part = ""] = s.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}

/** What is missing or odd, in a few words. */
export const PROBLEMS: Record<string, string> = {
  vendor: "name",
  receiptDate: "date",
  totalCents: "total",
  currency: "currency",
  cadTotalCents: "amount in CAD",
  gstCents: "GST",
  category: "category",
};
export const WARNINGS: Record<string, string> = {
  file_missing:
    "The original file is not in the Google Drive folder any more. Put it back (look in the Trash of Google Drive), then press Look for new receipts. If it is gone for good, scan the paper again and put the scan in the folder; then set this one to Don't count it.",
  file_changed: "The file in Google Drive was changed after it was added here.",
  gst_high: "The GST looks too high for this total. Please check both amounts.",
  gst_number:
    "From $100, the CRA wants the supplier's GST number on the receipt before GST can be claimed back. Type it if it is on the paper, or ask the supplier for a receipt that shows it.",
  future_date: "This date is in the future. Please check it.",
  taxes_over_total: "The tax is more than the total. Please check the amounts.",
};

export const FIELD_NAMES: Record<string, string> = {
  docType: "Kind of paper",
  vendor: "Name",
  receiptDate: "Date",
  currency: "Currency",
  totalCents: "Total",
  gstCents: "GST / HST",
  otherTaxCents: "PST / QST",
  cadTotalCents: "Total in CAD",
  paymentMethod: "Paid by",
  category: "Category",
  isRefund: "Refund",
  businessPercent: "Business part",
  gstNumber: "GST number",
  reference: "Reference",
  note: "Note",
  reason: "Reason",
  fingerprint: "Fingerprint of the file",
};
export const ACTIONS: Record<string, string> = {
  added: "added the file from Google Drive",
  file_accepted: "accepted the changed file",
  added_from_same_file: "added this entry from the same file",
  read: "read the file",
  edited: "changed",
  confirmed: "confirmed it",
  set_aside: "set it aside",
  reopened: "opened it again",
  not_duplicate: "said it is a different purchase than",
  read_again: "asked to read it again",
};
