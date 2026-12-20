// An admin order's stage, as the server decides it (spin-hobby-server src/modules/admin/orders/order-stage.ts): the one status the
// Orders list, the order drawer, the CSV and the packing slip all show, and what staff can still do with the order. The website only
// draws it; an answer from an older server without these fields falls back to the database's status.
import type { Order } from "../types";
import { ORDER_STATUS } from "./data";
import { isPickupOrder } from "./orderDelivery";

export type OrderStage =
  "pending" | "to_ship" | "to_pick_up" | "ready_for_pickup" | "picked_up" | "shipped" | "preorder" | "cancelled" | "refunded";
export type OrderAction = "ship" | "pickup_ready" | "picked_up" | "refund" | "cancel" | "restock";

/** The admin's order with the fields the server adds to each one (GET /admin/orders and /admin/orders/:id). */
export type StagedOrder = Order & {
  stage?: OrderStage;
  stage_label?: string;
  partly_refunded?: boolean;
  actions?: OrderAction[];
  refunded_cents?: number;
};

/**
 * The Orders tab for the server's "shipped" view (status 'shipped'). A pickup order that was picked up is 'shipped' too, with the
 * stage picked_up (its badge says PICKED UP), so while pickup is offered the tab names both stages it counts.
 */
export const shippedTabLabel = (pickupOffered: boolean) => (pickupOffered ? "Shipped / picked up" : "Shipped");

/** Each stage's badge colours: the same pairs as the statuses' (data.ts), no new ones. */
const STAGE_COLOURS: Record<OrderStage, keyof typeof ORDER_STATUS> = {
  pending: "pending",
  to_ship: "paid",
  to_pick_up: "paid",
  ready_for_pickup: "preorder_reserved",
  picked_up: "shipped",
  shipped: "shipped",
  preorder: "preorder_reserved",
  cancelled: "cancelled",
  refunded: "refunded",
};

/** The badge for an order: the server's stage and label, else (an older server) its status. */
export function stageBadge(o: Order) {
  const s = o as StagedOrder;
  const fallback = ORDER_STATUS[o.status] ?? ORDER_STATUS.pending;
  if (!s.stage || !s.stage_label) return fallback;
  const colours = ORDER_STATUS[STAGE_COLOURS[s.stage]] ?? fallback;
  return { ...colours, label: s.stage_label.toUpperCase() };
}

/** What the drawer offered before the server sent `actions` (kept for an older server only). */
function oldActions(o: StagedOrder): OrderAction[] {
  const paid = ["paid", "preorder_reserved", "shipped", "fulfilled"].includes(o.status);
  const left = o.total_cents - (o.refunded_cents ?? 0) > 0;
  const shipped = o.status === "shipped" || !!o.shipped_at;
  return [
    ...(["paid", "preorder_reserved", "fulfilled"].includes(o.status) && !isPickupOrder(o) ? (["ship"] as const) : []),
    ...(o.status === "paid" && isPickupOrder(o) ? (["pickup_ready", "picked_up"] as const) : []),
    ...(paid && left ? (["refund"] as const) : []),
    ...(o.status === "pending" || (paid && left && !shipped) ? (["cancel"] as const) : []),
    ...(o.status === "refunded" && !(o as { restocked_at?: string | null }).restocked_at ? (["restock"] as const) : []),
  ];
}

/** Whether staff can do `action` with the order now. */
export const can = (o: Order, action: OrderAction) => ((o as StagedOrder).actions ?? oldActions(o as StagedOrder)).includes(action);

/** Refunded so far, in cents (pending refunds count, as on the server). */
export const refundedOf = (o: Order) => (o as StagedOrder).refunded_cents ?? 0;
