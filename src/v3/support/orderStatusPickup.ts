// The order-status page's wording for an order picked up in Calgary (behind the localPickup flag): no "on its way", no
// "shipping to", and the handover in the history. The server's lookup says which orders are picked up ("delivery").
import { isOn } from "../../features";

/** Whether the looked-up order is collected in Calgary rather than shipped (always false with the flag off). */
export const isPickupLookup = (o: { delivery?: "ship" | "pickup" }) => isOn("localPickup") && o.delivery === "pickup";

/** A pickup order's status in a shopper's words, where it differs from a shipped one's. */
export const PICKUP_STATUS: Record<string, { label: string; tone: "wait" | "good" | "done"; next: string }> = {
  paid: { label: "Paid", tone: "wait", next: "We'll email you when it's ready to pick up in Calgary." },
  fulfilled: { label: "Paid", tone: "wait", next: "We'll email you when it's ready to pick up in Calgary." },
  shipped: { label: "Picked up", tone: "good", next: "You collected it in Calgary. Enjoy!" },
};

/** A pickup order's stage (the server's, as the admin shows it) in a shopper's words, where the status alone can't tell. */
export const PICKUP_STAGE: Record<string, { label: string; tone: "wait" | "good" | "done"; next: string }> = {
  ready_for_pickup: {
    label: "Ready for pickup",
    tone: "good",
    next: "It's ready to pick up in Calgary. Our email has the address and hours; bring your order number.",
  },
};
