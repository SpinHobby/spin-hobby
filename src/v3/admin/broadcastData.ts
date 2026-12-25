/*
 * Admin > Send news: the shapes the server's /admin/broadcasts answers with, and the words for them.
 */
import { shopWhen } from "./shopTime";

export interface Broadcast {
  id: string;
  subject: string;
  body: string;
  productIds: string[];
  /** `sending` can last days: what doesn't fit in the email limits waits for the next day. */
  status: "draft" | "sending" | "stopped" | "sent";
  /** Why it stopped by itself; null when the owner stopped it. */
  stopReason: string | null;
  /** When this exact version was last sent to the owner as a test. */
  testedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  sent: number;
  skipped: number;
  failed: number;
  waiting: number;
  /** The waiting ones who are still on the list. */
  remaining: number;
}

/** GET /admin/broadcasts. */
export interface BroadcastOverview {
  /** Why the server sends nothing; null when it does. */
  off: string | null;
  /** How many people a new email would go to now. */
  recipients: number;
  /** Confirmed people left out because they have pressed a stop link since. */
  stopped: number;
  /** How many emails to the list still fit in their share of the limits now; null: no limit. */
  roomNow: number | null;
  broadcasts: Broadcast[];
}

export const BROADCASTS_KEY = ["admin", "broadcasts"] as const;
/** The server's limits (dto/broadcast.dto.ts there). */
export const MAX_SUBJECT = 150;
export const MAX_BODY = 5000;
export const MAX_PRODUCTS = 12;

export const people = (n: number) => `${n.toLocaleString("en-CA")} ${n === 1 ? "person" : "people"}`;

export const STATUS_BADGE = {
  draft: { tone: "neutral", label: "Draft" },
  sending: { tone: "info", label: "Sending" },
  stopped: { tone: "warn", label: "Stopped" },
  sent: { tone: "good", label: "Sent" },
} as const;

/** The line under a subject in the list. */
export function progressLine(b: Broadcast) {
  if (b.status === "draft") return b.testedAt ? `Tested ${shopWhen(b.testedAt)}` : "Not tested yet";
  const total = b.sent + b.skipped + b.failed + b.waiting;
  return `${b.sent.toLocaleString("en-CA")} of ${people(total)}${b.startedAt ? ` · started ${shopWhen(b.startedAt)}` : ""}`;
}

/** What the limits mean for sending to `count` people now; null when all of them fit. */
export function limitLine(count: number, roomNow: number | null) {
  if (roomNow === null || count <= roomNow) return null;
  return `The email limit has room for ${roomNow.toLocaleString("en-CA")} now. The rest wait and go out by themselves as it resets. Order emails and sign-in codes go first. Each day also keeps some room for emails shoppers asked for, such as restock alerts, new arrivals and cart reminders; when there are more of those than fit, they wait for the next day too.`;
}
