// An order's shipping label as the server keeps it (spin-hobby-server ShippingLabelsService), and which courier the Buy label dialog
// starts on.
import { useQuery } from "@tanstack/react-query";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import type { Order } from "../types";
import { isPickupOrder } from "./orderDelivery";

export interface Purchase {
  shipmentId: string;
  rateId: string;
  carrier: string;
  service: string;
  costCents: number;
}
export interface Label extends Purchase {
  /** `buying`: it was asked for, and EasyPost has not confirmed it yet. */
  status: "buying" | "bought";
  trackingNumber: string | null;
  labelUrl: string | null;
}
export interface LabelAnswer {
  canBuy: boolean;
  label: Label | null;
}
export interface Rate {
  id: string;
  carrier: string;
  service: string;
  cents: number;
  /** Business days, when the courier says. */
  days: number | null;
}

export const labelPath = (o: Order) => `/admin/orders/${o.id}/shipping-label`;
export const labelKey = (o: Order) => ["admin", "shipping-label", o.id];

/** The order's label and whether one can be bought now. Asks nothing for a pickup, or while the `shippingLabels` flag is off. */
export const useShippingLabel = (o: Order) =>
  useQuery({
    queryKey: labelKey(o),
    queryFn: () => api<LabelAnswer>(labelPath(o)),
    enabled: isOn("shippingLabels") && !isPickupOrder(o),
  });

/** The server saves the shop's own flat prices under this name, not a courier's (ShippingRatesService). */
const FLAT_PRICE_CARRIER = "Spin Hobby";

/**
 * Where the Buy label dialog starts: the courier the buyer chose at checkout; without it, the fewest days for an Express order (none
 * when no courier says its days) and the cheapest for a Standard one. `notice` says why, unless it is what the buyer chose or simply
 * the cheapest for a flat Standard price. `rates` come from the server cheapest first.
 */
export function startingRate(o: Order, rates: Rate[]): { rate?: Rate; byBuyer: boolean; notice?: string } {
  const wanted = rates.find((r) => r.carrier === o.shipping_carrier && r.service === o.shipping_service);
  if (wanted) return { rate: wanted, byBuyer: true };

  const express = o.shipping_method === "express";
  const gone = o.shipping_carrier && o.shipping_carrier !== FLAT_PRICE_CARRIER;
  if (!express && !gone) return { rate: rates[0], byBuyer: false };

  const why = [
    express && "The buyer paid for Express shipping.",
    gone
      ? `${[o.shipping_carrier, o.shipping_service].filter(Boolean).join(" ")}, chosen at checkout, is not offered now.`
      : "No courier was saved with the order.",
  ];
  if (!express) return { rate: rates[0], byBuyer: false, notice: [...why, "The cheapest is selected."].filter(Boolean).join(" ") };

  const [fastest] = rates.filter((r) => r.days !== null).sort((a, b) => a.days! - b.days!);
  const start = fastest ? "The one with the fewest days is selected." : "No courier says how many days it takes, so none is selected.";
  return { rate: fastest, byBuyer: false, notice: [...why, start].join(" ") };
}
