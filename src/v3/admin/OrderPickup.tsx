// Admin > Orders > an order: its pickup steps and the buyer's gift note. Hooked into the order drawer (Screens.tsx); shows nothing
// for an ordinary shipped order that isn't a gift. Staff-only, so not behind a flag: pickup orders exist only once the shop offers it.
import { useEffect, useState } from "react";
import { Button, StatusBadge } from "../../components";
import { api } from "../../lib/api";
import type { Order } from "../types";
import { isPickupOrder, type WithDelivery } from "./orderDelivery";
import { can } from "./orderStage";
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
  const [ready, setReady] = useState(false); // marked ready for pickup
  const [emailed, setEmailed] = useState(false); // and the buyer has had the "ready to pick up" email
  const [confirmPicked, setConfirmPicked] = useState(false); // "Picked up" can't be undone: a second tap confirms it
  const [busy, setBusy] = useState<"" | "ready" | "picked">("");

  // whether it was marked ready and the email went out: the order's history (the list doesn't carry it)
  useEffect(() => {
    if (!pickup) return;
    let live = true;
    api<{ order: { order_events?: { event_type: string; data?: { emailed?: boolean } | null }[] } }>(`/admin/orders/${o.id}`)
      .then((r) => {
        if (!live) return;
        const steps = (r.order.order_events ?? []).filter((e) => e.event_type === "pickup_ready");
        setReady(steps.length > 0);
        setEmailed(steps.some((e) => e.data?.emailed === true));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [pickup, o.id]);

  if (!pickup && !order.gift_hide_prices && !order.gift_message) return null;

  const markReady = async () => {
    setBusy("ready");
    try {
      const r = await api<{ alreadyReady: boolean; customerEmailed: boolean; buyerHasEmail?: boolean }>(
        `/admin/orders/${o.id}/pickup-ready`,
        { method: "POST", body: "{}" },
      );
      setReady(true);
      setEmailed(!!r.buyerHasEmail || r.customerEmailed);
      update({}); // the drawer reads the order again: its status is now "Ready for pickup"
      flash(
        r.customerEmailed
          ? `Order #${o.id} is ready for pickup · customer emailed`
          : r.alreadyReady && r.buyerHasEmail
            ? `Order #${o.id} was already marked ready · no second email`
            : `Order #${o.id} is ready for pickup · no email sent (check the email settings, then press it again)`,
      );
    } catch (e) {
      flash(e instanceof Error ? e.message : "Couldn't mark it ready.");
    } finally {
      setBusy("");
    }
  };

  const markPickedUp = async () => {
    if (!confirmPicked) {
      setConfirmPicked(true);
      return;
    }
    setBusy("picked");
    try {
      await api(`/admin/orders/${o.id}/picked-up`, { method: "POST", body: "{}" });
      update({ status: "shipped", carrier: "Picked up in Calgary", tracking_number: null, shipped_at: new Date().toISOString() });
      flash(`Order #${o.id} picked up`);
    } catch (e) {
      flash(e instanceof Error ? e.message : "Couldn't record the pickup.");
      setConfirmPicked(false);
    } finally {
      setBusy("");
    }
  };

  // the pickup steps while the server offers them (a paid pickup order not collected yet; orderStage.ts)
  const open = can(o, "pickup_ready") || can(o, "picked_up");
  // cancelled or refunded before the buyer collected it
  const closed = o.status === "refunded" || o.status === "cancelled";
  return (
    <div className="ad-pickup">
      {pickup && (
        <div>
          <div className="ad-label">Pickup in Calgary</div>
          <div className="ad-pickup__row">
            <StatusBadge tone={o.status === "shipped" ? "good" : closed ? "neutral" : ready ? "info" : "warn"}>
              {o.status === "shipped"
                ? "Picked up"
                : closed
                  ? "Nothing to collect"
                  : ready
                    ? emailed
                      ? "Ready · buyer emailed"
                      : "Ready · email not sent"
                    : open
                      ? "Get it ready"
                      : "Not paid"}
            </StatusBadge>
            {open && (
              <span className="ad-row-gap">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={markReady}
                  loading={busy === "ready"}
                  disabled={busy !== "" || (ready && emailed)}
                >
                  {ready && !emailed ? "Send the ready email" : "Ready for pickup"}
                </Button>
                <Button variant="ghost" size="sm" onClick={markPickedUp} loading={busy === "picked"} disabled={busy !== ""}>
                  {confirmPicked ? `Confirm #${o.id} picked up` : "Picked up"}
                </Button>
              </span>
            )}
          </div>
          {confirmPicked && open && (
            <p className="ad-pickup__hint">Only once the buyer has it in hand: this marks the order done and can't be undone.</p>
          )}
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
