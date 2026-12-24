import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Banner, Button, ConfirmDialog, Dialog, RadioGroup } from "../../components";
import { api } from "../../lib/api";
import { money } from "../format";
import type { Order } from "../types";
import { addressLine } from "./data";
import { can } from "./orderStage";
import {
  labelKey,
  labelPath,
  startingRate,
  unusedLabel,
  useShippingLabel,
  voidLabelWords,
  type Label,
  type LabelAnswer,
  type Purchase,
  type Rate,
} from "./shippingLabel";

/**
 * The order drawer's shipping label (behind the `shippingLabels` flag): the owner fetches the couriers' prices for the order, chooses one,
 * and confirms the amount before it is bought through EasyPost with the shop's money. Staff see a bought label, to print it and ship the
 * order. Whether one can be bought is the server's answer (spin-hobby-server ShippingLabelsService: a switch there, off by default; paid
 * orders within Canada only), and the server never buys two for one order, whatever is pressed here twice.
 */

interface Quote {
  shipmentId: string;
  parcel: { weightG: number; lengthCm: number; widthCm: number; heightCm: number };
  rates: Rate[];
}

export function OrderLabel({
  o,
  isOwner,
  flash,
  onLabel,
}: {
  o: Order;
  isOwner: boolean;
  flash: (message: string) => void;
  /** The order has a label: its carrier and tracking number, for the Ship step's fields. Must keep its identity between renders. */
  onLabel: (carrier: string, trackingNumber: string) => void;
}) {
  const path = labelPath(o);
  const queryKey = labelKey(o);
  const queryClient = useQueryClient();
  const { data } = useShippingLabel(o);
  const [asking, setAsking] = useState<Purchase | null>(null);
  const quote = useMutation({ mutationFn: () => api<Quote>(`${path}/rates`, { method: "POST" }) });
  const buy = useMutation({
    mutationFn: (p: Purchase) =>
      api<{ label: Label }>(`${path}/buy`, {
        method: "POST",
        body: JSON.stringify({ shipmentId: p.shipmentId, rateId: p.rateId, cents: p.costCents }),
      }),
    onSuccess: ({ label }) => {
      queryClient.setQueryData<LabelAnswer>(queryKey, { canBuy: false, label });
      flash(`Label bought for order #${o.id} · ${money(label.costCents)}`);
      close();
    },
    // a purchase whose answer was lost shows as not confirmed
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });
  const close = () => {
    setAsking(null);
    quote.reset();
    buy.reset();
  };

  const label = data?.label;
  const carrier = label?.carrier;
  const trackingNumber = label?.trackingNumber;
  useEffect(() => {
    if (carrier && trackingNumber) onLabel(carrier, trackingNumber);
  }, [carrier, trackingNumber, onLabel]);

  const canBuy = isOwner && !!data?.canBuy && can(o, "ship");
  if (!label && !canBuy) return null;
  const stranded = o.status === "cancelled" || o.status === "refunded" ? unusedLabel(o, label) : null;
  return (
    <div>
      <div className="ad-label">Shipping label</div>
      {label ? (
        <div className="ad-callout">
          <span>
            <b>
              {label.carrier} {label.service}
            </b>{" "}
            · {money(label.costCents)}
            {label.status === "buying"
              ? " · EasyPost has not confirmed this purchase yet"
              : ` · ${label.trackingNumber ?? "no tracking number came with it: look it up in EasyPost"}`}
          </span>
          {label.status === "buying"
            ? isOwner && (
                <Button variant="ghost" size="sm" onClick={() => setAsking(label)}>
                  Finish buying
                </Button>
              )
            : label.labelUrl && (
                <a className="ad-link" href={label.labelUrl} target="_blank" rel="noopener noreferrer">
                  Open label
                </a>
              )}
        </div>
      ) : (
        <Button variant="ghost" size="sm" onClick={() => quote.mutate()} loading={quote.isPending}>
          Buy label
        </Button>
      )}
      {stranded && (
        <div style={{ marginTop: 8 }}>
          <Banner>
            <b>Do not use this label</b>: the order was {o.stage === "cancelled" ? "cancelled" : "refunded"}. {voidLabelWords(stranded)}.
          </Banner>
        </div>
      )}
      {quote.error && (
        <Banner tone="error" onDismiss={quote.reset}>
          {quote.error.message}
        </Banner>
      )}
      {quote.data && !asking && <ChooseRate order={o} quote={quote.data} onClose={close} onChoose={setAsking} />}
      {asking && (
        <ConfirmDialog
          title={label ? "Finish buying this label?" : `Buy this label for ${money(asking.costCents)}?`}
          confirmLabel={label ? "Finish buying" : `Buy for ${money(asking.costCents)}`}
          cancelLabel="Not now"
          busy={buy.isPending}
          onCancel={buy.isPending ? () => undefined : close}
          onConfirm={() => buy.mutate(asking)}
          message={
            <>
              <p>
                {label ? (
                  <>
                    EasyPost did not confirm the {asking.carrier} {asking.service} label for order #{o.id}. This asks about that same
                    purchase, and completes it for <b>{money(asking.costCents)}</b> if it did not go through. It never pays for a second
                    label.
                  </>
                ) : (
                  <>
                    This spends <b>{money(asking.costCents)}</b> of the shop's money at EasyPost on a {asking.carrier} {asking.service}{" "}
                    label for order #{o.id}. The order is not marked shipped, and the buyer is not emailed.
                  </>
                )}
              </p>
              {buy.error && (
                <p className="ui-error" role="alert">
                  {buy.error.message}
                </p>
              )}
            </>
          }
        />
      )}
    </div>
  );
}

function ChooseRate({
  order,
  quote,
  onClose,
  onChoose,
}: {
  order: Order;
  quote: Quote;
  onClose: () => void;
  onChoose: (purchase: Purchase) => void;
}) {
  const { shipmentId, parcel, rates } = quote;
  const start = startingRate(order, rates);
  const [rateId, setRateId] = useState(start.rate?.id ?? "");
  const rate = rates.find((r) => r.id === rateId);

  return (
    <Dialog
      title={`Label for order #${order.id}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!rate}
            onClick={() => rate && onChoose({ shipmentId, rateId, carrier: rate.carrier, service: rate.service, costCents: rate.cents })}
          >
            {rate ? `Continue with ${money(rate.cents)}` : "Choose a courier"}
          </Button>
        </>
      }
    >
      <p style={{ margin: 0 }}>
        To {addressLine(order)}. Priced for {parcel.weightG / 1000} kg, {parcel.lengthCm} × {parcel.widthCm} × {parcel.heightCm} cm, worked
        out from the items' sizes: a heavier or bigger box can cost more afterwards.
      </p>
      <p style={{ margin: 0 }}>
        Shipping paid by the buyer: <b>{order.shipping_method === "express" ? "Express" : "Standard"}</b> ·{" "}
        {order.shipping_cents ? money(order.shipping_cents) : "Free"}
      </p>
      {start.notice && <Banner>{start.notice}</Banner>}
      <RadioGroup
        label="Courier"
        value={rateId}
        onChange={setRateId}
        options={rates.map((r) => ({
          value: r.id,
          label: `${r.carrier} ${r.service} · ${money(r.cents)}`,
          description:
            [
              r.days && `${r.days} business day${r.days === 1 ? "" : "s"}`,
              start.byBuyer && r === start.rate && "chosen by the buyer at checkout",
            ]
              .filter(Boolean)
              .join(" · ") || undefined,
        }))}
      />
    </Dialog>
  );
}
