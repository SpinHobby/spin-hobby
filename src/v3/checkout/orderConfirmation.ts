import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { statusWords } from "../support/orderWords";

/** What GET /orders/confirmation returns: Order status's summary plus where it goes and how (a pickup order: who collects it, no address). */
export interface ConfirmedOrder {
  id: number;
  status: string;
  /** The order's stage by the shop's own rule, as Order status gets it. */
  stage?: string;
  /** Paid after it had been cancelled, and the shop is still checking its items. Absent from an older server. */
  afterCancel?: boolean;
  subtotalCents: number;
  discountCode: string | null;
  discountCents: number;
  /** The code gave free shipping, not money off (discountCents is 0). Absent for every other order. */
  freeShippingCode?: boolean;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  refundedCents: number;
  items: { name: string; imageUrl: string | null; quantity: number; unitPriceCents: number; isPreorder: boolean }[];
  shipTo: null | {
    firstName: string | null;
    lastName: string | null;
    address1: string | null;
    address2: string | null;
    city: string | null;
    province: string | null;
    postalCode: string | null;
    country: string | null;
  };
  delivery: { method: string; carrier: string | null; service: string | null; days: number | null };
  /** Set for a pickup order (shipTo is then null): the collector and the owner's instructions. Absent from an older server. */
  pickup?: { firstName: string | null; lastName: string | null; instructions: string | null } | null;
}

/** Where the order stands and what happens next, in Order status's words. */
export const confirmedWords = (o: ConfirmedOrder) => statusWords({ ...o, delivery: o.pickup ? "pickup" : "ship" });

/**
 * The confirmation's server answer, shared by the thank-you page's status line and the details card. Asked for once: the server allows
 * a visitor few of these, so a failed one isn't asked for again when the buyer comes back to the window.
 */
export function useOrderConfirmation(orderId: number, email: string, enabled = true) {
  const trimmed = email.trim();
  return useQuery({
    queryKey: ["orders", "confirmation", orderId, trimmed.toLowerCase()],
    queryFn: () =>
      api<{ order: ConfirmedOrder }>(`/orders/confirmation?${new URLSearchParams({ order: String(orderId), email: trimmed })}`).then(
        (r) => r.order,
      ),
    enabled: enabled && !!trimmed,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
}
