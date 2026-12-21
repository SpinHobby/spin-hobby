// Local pickup and the gift note at checkout: the rules, apart from the pieces in PickupAndGift.tsx. Behind the localPickup flag.
import { isOn } from "../../features";

export type Delivery = "ship" | "pickup";

/** What the gift fields hold: an optional note and the "this is a gift" tick (two separate choices). */
export interface Gift {
  isGift: boolean;
  message: string;
}
export const NO_GIFT: Gift = { isGift: false, message: "" };
export const GIFT_MESSAGE_MAX = 200;

/** The owner's pickup instructions while pickup is offered here (flag on, server offering it), else null: no pickup at all. */
export function pickupOffer(config: { pickupInstructions?: string | null } | null | undefined): string | null {
  if (!isOn("localPickup")) return null;
  return config?.pickupInstructions?.trim() || null;
}

/** Whether the gift fields show (the same flag as pickup). */
export const giftOffered = () => isOn("localPickup");

/** What the checkout intent carries for the gift: the tick and the note, each only when the buyer gave it (nothing with the flag off). */
export function giftBody(gift: Gift) {
  if (!giftOffered()) return {};
  const message = gift.message.trim().slice(0, GIFT_MESSAGE_MAX);
  return { ...(gift.isGift ? { giftHidePrices: true } : {}), ...(message ? { giftMessage: message } : {}) };
}

/** A pickup order needs who collects it: a name and a phone number to reach them (no address). */
export function pickupErrors(a: { firstName: string; lastName: string; phone: string }) {
  const e: Partial<Record<"firstName" | "lastName" | "phone", string>> = {};
  if (!a.firstName.trim()) e.firstName = "Required";
  if (!a.lastName.trim()) e.lastName = "Required";
  if (a.phone.replace(/\D/g, "").length < 10) e.phone = "Required for pickup";
  return e;
}

const PLACED_KEY = (orderId: number) => `spin.pickup.${orderId}`;

/**
 * Keeps the pickup instructions of the order just placed for this tab (sessionStorage), so a reload of /checkout/success?order=N
 * still says pickup and repeats them instead of talking about tracking. Best effort: storage may be blocked.
 */
export function rememberPickup(orderId: number, instructions: string) {
  try {
    sessionStorage.setItem(PLACED_KEY(orderId), instructions);
  } catch {
    /* private mode or storage full: the reload falls back to the general wording */
  }
}

/** The pickup instructions kept for this order in this tab, while the flag is on; else null (a shipped order, or not known). */
export function recalledPickup(orderId: number): string | null {
  if (!isOn("localPickup")) return null;
  try {
    return sessionStorage.getItem(PLACED_KEY(orderId)) || null;
  } catch {
    return null;
  }
}
