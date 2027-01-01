import { Link } from "react-router-dom";
import { Card } from "../../components/layout/Card";
import { Skeleton } from "../../components/feedback/Feedback";
import { price } from "../format";
import { photo } from "../photo";
import { regionMismatch } from "./addressCheck";
import { movedOn } from "../support/orderWords";
import { confirmedWords, useOrderConfirmation, type ConfirmedOrder } from "./orderConfirmation";
import { eitherWay } from "./paymentSettled";
import { shopOptionTime } from "../shopTransit";
import "./checkoutTruth.scss";

/*
 * Checkout telling the whole truth: the postal code has to match the province (tax follows the address), US buyers are told about
 * duties before they pay, and the page after paying shows what was bought. Kept out of Checkout.tsx, which only places these.
 */

/** Under the address fields, as soon as a complete postal code and the province disagree: what's wrong and how to fix it. */
export function RegionNote({
  id,
  address,
}: {
  /** The postal code input points at this with aria-describedby (regionNoteId), so going back to the field reads it again. */
  id: string;
  address: { country: "CA" | "US"; province: string; postalCode: string };
}) {
  const problem = regionMismatch(address);
  if (!problem) return null;
  return (
    <p id={id} className="co-c6 co-region" role="alert">
      {problem.message}
    </p>
  );
}

/**
 * Near the total when the order ships to the US: since the US ended its duty-free allowance for small parcels, the carrier can
 * collect duties and fees at the door. Nothing promised, no estimate. Behind the checkoutTruth flag.
 */
export function UsDutiesNote({ byPay = false }: { byPay?: boolean }) {
  // byPay: the copy above the pay button, shown only where the order summary (and the note in it) folds away, on phones
  return (
    <p className={`co-note co-duties ${byPay ? "co-duties--pay" : ""}`}>
      The price shown doesn&apos;t include US import duties, taxes or carrier fees. The carrier may collect them on delivery.{" "}
      <Link to="/support#shipping">Shipping and duties</Link>
    </p>
  );
}

/** "Canada Post · Expedited Parcel, 3 business days, tracked", in the checkout's own words (Checkout.tsx optionName and optionTime). */
function deliveryLabel(d: ConfirmedOrder["delivery"]) {
  const name =
    !d.carrier || d.carrier === "Spin Hobby"
      ? (d.service ?? (d.method === "express" ? "Express" : "Standard"))
      : `${d.carrier} · ${d.service ?? ""}`;
  const time =
    d.days != null
      ? `${d.days} business day${d.days === 1 ? "" : "s"}, tracked`
      : d.method === "express"
        ? shopOptionTime("express")
        : d.carrier === "Spin Hobby" || !d.carrier
          ? shopOptionTime("standard")
          : "Tracked";
  return { name, time };
}

/** The Delivery column: how the order gets to the buyer and when, or where it stands once "when" no longer holds. */
function deliveryLines(o: ConfirmedOrder) {
  const usual = o.pickup
    ? { name: "Pickup in Calgary", time: "Free. We'll email you when it's ready to collect." }
    : deliveryLabel(o.delivery);
  if (o.afterCancel) return { ...usual, time: `We'll email you either way: ${eitherWay(o.pickup ? "pickup" : "ship")}` };
  // a parcel on its way still takes the courier's time
  if (movedOn(o) && o.stage !== "shipped") return { ...usual, time: confirmedWords(o).next };
  return usual;
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`co-row ${strong ? "co-row--total" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

/**
 * The confirmation page's details: items, money, address and delivery, read from the server with Order status's rule (the order
 * number and the email it was placed with; the server answers only for a paid order placed within a day). Without the email, or
 * when the server says no, the page keeps its thank-you and its Order status link. Behind the checkoutTruth flag.
 */
/** A cancelled or refunded order (or one partly refunded) mustn't read "Total paid" as if nothing happened. */
function totalLabel(o: Pick<ConfirmedOrder, "status" | "refundedCents">) {
  if (o.status === "cancelled") return "Total (order cancelled)";
  if (o.status === "refunded") return "Total (refunded)";
  if (o.refundedCents > 0) return "Total paid (part refunded)";
  return "Total paid";
}

export function OrderConfirmation({ orderId, email }: { orderId: number; email: string }) {
  const { data, isPending, isError } = useOrderConfirmation(orderId, email);
  if (!email.trim() || isError) return null;
  if (isPending)
    return (
      <Card className="co-confirm" padded>
        <Skeleton height={68} />
        <Skeleton height={14} width="60%" />
        <Skeleton height={14} width="40%" />
      </Card>
    );
  const o = data;
  const to = o.shipTo;
  const pickup = o.pickup ?? null;
  const delivery = deliveryLines(o);
  const name = [(pickup ?? to)?.firstName, (pickup ?? to)?.lastName].filter(Boolean).join(" ");
  const place = to ? [to.city, to.province, to.postalCode].filter(Boolean).join(" ") : "";
  return (
    <Card className="co-confirm" title="Your order" padded>
      <div className="co-lines">
        {o.items.map((i, n) => (
          <div key={n} className="co-line">
            <div className={`sh-thumb ${i.imageUrl ? "" : "sh-ph sh-ph--sm"}`} style={{ width: 56, height: 56 }}>
              {i.imageUrl && <img {...photo(i.imageUrl, 112)} alt="" loading="lazy" />}
            </div>
            <div className="co-line__main">
              <span className="co-line__name">{i.name}</span>
              {i.isPreorder && <span className="co-pre">Pre-order</span>}
              <span className="co-note">
                {i.quantity} × {price(i.unitPriceCents)}
              </span>
            </div>
            <b className="co-line__price">{price(i.unitPriceCents * i.quantity)}</b>
          </div>
        ))}
      </div>
      <div className="co-totals">
        <Line label="Subtotal" value={price(o.subtotalCents)} />
        {o.discountCents > 0 && (
          <Line label={`Discount${o.discountCode ? ` (${o.discountCode})` : ""}`} value={`−${price(o.discountCents)}`} />
        )}
        {o.freeShippingCode && <Line label={`Code (${o.discountCode})`} value="Free shipping" />}
        <Line label={pickup ? "Pickup in Calgary" : "Shipping"} value={o.shippingCents ? price(o.shippingCents) : "Free"} />
        <Line label="Tax" value={price(o.taxCents)} />
        <Line label={totalLabel(o)} value={price(o.totalCents)} strong />
        {o.refundedCents > 0 && <Line label="Refunded" value={`−${price(o.refundedCents)}`} />}
        {to?.country === "US" && o.status !== "cancelled" && o.status !== "refunded" && <UsDutiesNote />}
      </div>
      <div className="co-confirm__cols">
        {to ? (
          <div>
            <h3>Shipping to</h3>
            <address>
              {name && <span>{name}</span>}
              {to.address1 && <span>{to.address1}</span>}
              {to.address2 && <span>{to.address2}</span>}
              {place && <span>{place}</span>}
              <span>{to.country === "US" ? "United States" : "Canada"}</span>
            </address>
          </div>
        ) : (
          <div>
            <h3>Picked up by</h3>
            <p>
              {name && <span>{name}</span>}
              <span>In Calgary</span>
            </p>
          </div>
        )}
        <div>
          <h3>Delivery</h3>
          <p>
            <span>{delivery.name}</span>
            <span className="co-note">{delivery.time}</span>
          </p>
        </div>
      </div>
    </Card>
  );
}
