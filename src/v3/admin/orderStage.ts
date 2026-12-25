// An admin order's stage, as the server decides it (spin-hobby-server src/modules/admin/orders/order-stage.ts): the one status the
// Orders list, the order drawer, the CSV and the packing slip all show, and what staff can still do with the order. The website only
// draws it; an answer from an older server without these fields falls back to the database's status.
import type { Order, OrderStage } from "../types";
import { ORDER_STATUS } from "./data";
import { isPickupOrder } from "./orderDelivery";

export type { OrderStage };
export type OrderAction = "ship" | "pickup_ready" | "picked_up" | "refund" | "cancel" | "restock";

/** The payment check has no definite answer for the order's charge (the server's payment-facts.ts). */
export interface PaymentUnanswered {
  since: string;
  latest_attempt_at: string;
  /** When staff may cancel it: 15 minutes after its latest attempt (unless the provider says it is in progress). */
  cancel_from: string;
  provider: "square" | "paypal";
  in_progress: boolean;
  /** The provider holds a payment the shop does not record by itself (`reason` says why); missing from an older server. */
  needs_person?: boolean;
  reason: string | null;
  last_checked_at: string | null;
  alerted: boolean;
  payment_check_on: boolean;
}
/** Staff cancelled the order while its payment was unanswered. Everything but `at` is missing from an older server. */
export interface CancelledUnanswered {
  at: string;
  /** The provider has said since that it took nothing. */
  nothing_taken_at?: string | null;
  /** The payment check still asks the provider, for a week at most, and records a payment that arrives. */
  watching?: boolean;
  needs_person?: boolean;
  reason?: string | null;
}
/** A payment arrived after the order was cancelled; `open` while it waits for staff to ship or refund it. */
export interface PaidAfterCancel {
  at: string;
  cancelled_by: "staff" | "hold" | "other";
  stock_short: boolean;
  also_paid: number[];
  open: boolean;
}

/**
 * The admin's order with the fields the server adds to each one (GET /admin/orders and /admin/orders/:id). The payment fields are null
 * for an ordinary order and missing from an older server (orderPayment.ts).
 */
export type StagedOrder = Order & {
  stage_label?: string;
  partly_refunded?: boolean;
  actions?: OrderAction[];
  refunded_cents?: number;
  payment_unanswered?: PaymentUnanswered | null;
  cancelled_unanswered?: CancelledUnanswered | null;
  paid_after_cancel?: PaidAfterCancel | null;
  /** The stock check flagged it: some of its units may have been gone already when it was paid. */
  stock_short?: boolean;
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

/** What an order's badge is drawn from: every admin answer that shows an order's status carries it. */
export type OrderStatusFields = Pick<StagedOrder, "status" | "stage" | "stage_label">;

/** The badge for an order: the server's stage and label, else (an older server) its status. */
export function stageBadge(o: OrderStatusFields) {
  const fallback = ORDER_STATUS[o.status] ?? ORDER_STATUS.pending;
  if (!o.stage || !o.stage_label) return fallback;
  const colours = ORDER_STATUS[STAGE_COLOURS[o.stage]] ?? fallback;
  return { ...colours, label: o.stage_label.toUpperCase() };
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
