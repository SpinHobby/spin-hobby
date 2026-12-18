// Pickup and gift on an admin order (the server sends these columns with every order; types.ts's Order doesn't name them yet).
import type { Order } from "../types";

/** The order's delivery and gift columns (the server sends them with every order). */
export type WithDelivery = Order & {
  delivery_method?: "ship" | "pickup" | null;
  gift_message?: string | null;
  gift_hide_prices?: boolean | null;
};

export const isPickupOrder = (o: Order) => (o as WithDelivery).delivery_method === "pickup";

/** "Pickup in Calgary" for a pickup order (where a shipped one names its shipping), else null. */
export const pickupLabel = (o: Order) => (isPickupOrder(o) ? "Pickup in Calgary" : null);
