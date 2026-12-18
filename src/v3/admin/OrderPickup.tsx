// Admin > Orders > an order: its pickup steps and the buyer's gift note. Hooked into the order drawer (Screens.tsx); shows nothing
// for an ordinary shipped order that isn't a gift. Staff-only, so not behind a flag: pickup orders exist only once the shop offers it.
import { useEffect, useState } from "react";
import { Button, StatusBadge } from "../../components";
import { api } from "../../lib/api";
import type { Order } from "../types";
import { isPickupOrder, type WithDelivery } from "./orderDelivery";
import "./orderPickup.scss";

export function OrderPickupAndGift({
  o,
  flash,
  update,
}: {
  o: Order;
  flash: (m: string) => void;
  update: (patch: Partial<Order>) => void;
}) {
  const order = o as WithDelivery;
  const pickup = isPickupOrder(o);
  const [ready, setReady] = useState(false); // the buyer has had the "ready to pick up" email
  const [busy, setBusy] = useState<"" | "ready" | "picked">("");

  // whether the ready email went out already: the order's history (the list doesn't carry it)
  useEffect(() => {
    if (!pickup) return;
    let live = true;
    api<{ order: { order_events?: { event_type: string }[] } }>(`/admin/orders/${o.id}`)
      .then((r) => live && setReady(!!r.order.order_events?.some((e) => e.event_type === "pickup_ready")))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [pickup, o.id]);

  if (!pickup && !order.gift_hide_prices && !order.gift_message) return null;

  const markReady = async () => {
    setBusy("ready");
    try {
      const r = await api<{ alreadyReady: boolean; customerEmailed: boolean }>(`/admin/orders/${o.id}/pickup-ready`, {
        method: "POST",
        body: "{}",
      });
      setReady(true);
      flash(
        r.alreadyReady
          ? `Order #${o.id} was already marked ready · no second email`
          : `Order #${o.id} is ready for pickup${r.customerEmailed ? " · customer emailed" : " · no email sent (check the email settings)"}`,
      );
    } catch (e) {
      flash(e instanceof Error ? e.message : "Couldn't mark it ready.");
    } finally {
      setBusy("");
    }
  };

  const markPickedUp = async () => {
    setBusy("picked");
    try {
      await api(`/admin/orders/${o.id}/picked-up`, { method: "POST", body: "{}" });
      update({ status: "shipped", carrier: "Picked up in Calgary", tracking_number: null, shipped_at: new Date().toISOString() });
      flash(`Order #${o.id} picked up`);
    } catch (e) {
      flash(e instanceof Error ? e.message : "Couldn't record the pickup.");
    } finally {
      setBusy("");
    }
  };

  const open = o.status === "paid";
  return (
    <div className="ad-pickup">
      {pickup && (
        <div>
          <div className="ad-label">Pickup in Calgary</div>
          <div className="ad-pickup__row">
            <StatusBadge tone={o.status === "shipped" ? "good" : ready ? "info" : "warn"}>
              {o.status === "shipped" ? "Picked up" : ready ? "Ready · buyer emailed" : open ? "Get it ready" : "Not paid"}
            </StatusBadge>
            {open && (
              <span className="ad-row-gap">
                <Button variant="ghost" size="sm" onClick={markReady} loading={busy === "ready"} disabled={busy !== "" || ready}>
                  Ready for pickup
                </Button>
                <Button variant="ghost" size="sm" onClick={markPickedUp} loading={busy === "picked"} disabled={busy !== ""}>
                  Picked up
                </Button>
              </span>
            )}
          </div>
          <p className="ad-muted ad-pickup__hint">
            No shipping: the buyer collects it. Ready emails them the pickup instructions, once. Mark it picked up when they have it.
          </p>
        </div>
      )}
      {(order.gift_hide_prices || order.gift_message) && (
        <div>
          <div className="ad-label">Gift</div>
          {order.gift_hide_prices && <p className="ad-pickup__hint">Leave prices and the receipt out of the box.</p>}
          {order.gift_message && <blockquote className="ad-pickup__note">{order.gift_message}</blockquote>}
        </div>
      )}
    </div>
  );
}
