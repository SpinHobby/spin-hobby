// Local pickup and the gift note at checkout: the rules, apart from the pieces in PickupAndGift.tsx. Behind the localPickup flag.
import { isOn } from "../../features";

export type Delivery = "ship" | "pickup";

/** What the gift fields hold: an optional note and the "this is a gift" tick. */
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

/** What the checkout intent carries for the gift: nothing at all unless the buyer ticked it. */
export function giftBody(gift: Gift) {
  if (!giftOffered() || !gift.isGift) return {};
  const message = gift.message.trim().slice(0, GIFT_MESSAGE_MAX);
  return { giftHidePrices: true, ...(message ? { giftMessage: message } : {}) };
}

/** A pickup order needs who collects it: a name and a phone number to reach them (no address). */
export function pickupErrors(a: { firstName: string; lastName: string; phone: string }) {
  const e: Partial<Record<"firstName" | "lastName" | "phone", string>> = {};
  if (!a.firstName.trim()) e.firstName = "Required";
  if (!a.lastName.trim()) e.lastName = "Required";
  if (a.phone.replace(/\D/g, "").length < 10) e.phone = "Required for pickup";
  return e;
}
