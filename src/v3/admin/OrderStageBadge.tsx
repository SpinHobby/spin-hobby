import { stageBadge, type OrderStatusFields } from "./orderStage";

/** An order's status, drawn the same wherever the admin shows one: the server's one stage for it (orderStage.ts). */
export function OrderStageBadge({ order }: { order: OrderStatusFields }) {
  const badge = stageBadge(order);
  return (
    <span className="sh-badge" style={{ background: badge.bg, color: badge.fg }}>
      {badge.label}
    </span>
  );
}
