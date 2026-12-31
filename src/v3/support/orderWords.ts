// An order in a shopper's words: its status, its history and its tracking link. The Order status page (no account needed) and the
// account page's Orders tab both read them from here, and checkout's confirmation once the server has answered for the order, so they
// never describe the same order differently.
import { eitherWay, PAID_AFTER_CANCEL } from "../checkout/paymentSettled";
import { price } from "../format";
import { isPickupLookup, PICKUP_STAGE, PICKUP_STATUS } from "./orderStatusPickup";

/** A status in a shopper's words, and what happens next. */
export interface StatusWords {
  label: string;
  tone: "wait" | "good" | "done";
  next: string;
}

const STATUS: Record<string, StatusWords> = {
  paid: { label: "Paid", tone: "wait", next: "We're packing it. You'll get an email with tracking when it ships." },
  fulfilled: { label: "Paid", tone: "wait", next: "We're packing it. You'll get an email with tracking when it ships." },
  preorder_reserved: {
    label: "Pre-order reserved",
    tone: "wait",
    next: "Your item is reserved. It ships when it's released, and you'll get an email with tracking then.",
  },
  shipped: { label: "Shipped", tone: "good", next: "It's on its way." },
  refunded: { label: "Refunded", tone: "done", next: "This order was refunded to the card or account you paid with." },
  cancelled: { label: "Cancelled", tone: "done", next: "This order was cancelled." },
};

/** Each step of an order's history a shopper is told about. */
export const EVENT_LABEL: Record<string, string> = {
  created: "Order placed",
  paid: "Paid",
  shipped: "Shipped",
  pickup_ready: "Ready for pickup",
  picked_up: "Picked up",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

/** The order's status in a shopper's words: by the server's stage where the status alone can't tell, else by its status. */
export function statusWords(o: {
  status: string;
  stage?: string;
  delivery?: "ship" | "pickup";
  refundedCents: number;
  totalCents: number;
  /** Paid after it had been cancelled, and the shop is still checking its items. An older API never sends it. */
  afterCancel?: boolean;
}): StatusWords {
  const words = usualWords(o);
  if (!o.afterCancel) return words;
  return { ...words, next: `${PAID_AFTER_CANCEL} We'll email you either way: ${eitherWay(isPickupLookup(o) ? "pickup" : "ship")}` };
}

function usualWords(o: Parameters<typeof statusWords>[0]): StatusWords {
  const pickup = isPickupLookup(o) ? (o.stage && PICKUP_STAGE[o.stage]) || PICKUP_STATUS[o.status] : undefined;
  if (pickup) return pickup;
  // an order the shop cancelled after it was paid is refunded in full, and says so with the amount
  if (o.stage === "cancelled" && o.status === "refunded")
    return {
      label: "Cancelled",
      tone: "done",
      next: `This order was cancelled and ${price(o.refundedCents || o.totalCents)} refunded to the card or account you paid with.`,
    };
  return STATUS[o.status] ?? { label: o.status, tone: "wait", next: "" };
}

const MOVED_ON = ["shipped", "ready_for_pickup", "picked_up", "cancelled", "refunded"];

/** The order is past the wait its confirmation describes: sent, ready to collect, handed over, cancelled or refunded. */
export const movedOn = (o: { status: string; stage?: string }) => MOVED_ON.includes(o.stage ?? o.status);

/** A carrier's tracking page, where we know it. */
export function trackingUrl(carrier: string | null, number: string) {
  const c = (carrier ?? "").toLowerCase();
  const n = encodeURIComponent(number);
  if (c.includes("canada post")) return `https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor=${n}`;
  if (c.includes("ups")) return `https://www.ups.com/track?tracknum=${n}`;
  if (c.includes("fedex")) return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
  if (c.includes("purolator")) return `https://www.purolator.com/en/shipping/tracker?pin=${n}`;
  if (c.includes("usps")) return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
  return null;
}
