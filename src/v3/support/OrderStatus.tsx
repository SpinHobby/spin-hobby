import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import "../../components/styles/tokens.scss";
import "./support.scss";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import { dateLabel, price } from "../format";
import { SUPPORT_EMAIL } from "../links";
import { photo } from "../photo";
import { useDocumentHead } from "../seo";
import { isPickupLookup } from "./orderStatusPickup";
import { EVENT_LABEL, statusWords, trackingUrl } from "./orderWords";

/** What GET /orders/lookup returns: only what a shopper needs to follow their order. */
interface FoundOrder {
  id: number;
  status: string;
  /** The order's stage by the shop's own rule (the admin shows the same): cancelled, ready for pickup, picked up... */
  stage?: string;
  /** Paid after it had been cancelled, and the shop is still checking its items. Absent from an older server. */
  afterCancel?: boolean;
  createdAt: string;
  shippingMethod: string;
  delivery?: "ship" | "pickup";
  subtotalCents: number;
  discountCode?: string | null;
  discountCents?: number;
  /** The code gave free shipping, not money off. Absent for every other order. */
  freeShippingCode?: boolean;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  refundedCents: number;
  carrier: string | null;
  trackingNumber: string | null;
  shippedAt: string | null;
  shipTo: { city: string | null; province: string | null; country: string | null };
  items: { name: string; imageUrl: string | null; quantity: number; unitPriceCents: number; isPreorder: boolean }[];
  events: { type: string; at: string }[];
}

/**
 * /order-status: find an order without an account, with its number and the email it was placed with (as on the confirmation
 * email, whose link fills in the number). Shows its status, items, totals and tracking.
 */
export default function OrderStatus() {
  const { pathname, search } = useLocation();
  useDocumentHead({
    title: "Order status | Spin Hobby",
    description: "Check the status of your Spin Hobby order with your order number and email.",
    path: pathname,
  });
  const [number, setNumber] = useState(() => new URLSearchParams(search).get("order")?.replace(/\D/g, "") ?? "");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [order, setOrder] = useState<FoundOrder | null>(null);

  const find = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setOrder(null);
    const n = number.replace(/\D/g, "");
    if (!n || !email.trim()) {
      setError("Enter your order number and the email you used at checkout.");
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ order: FoundOrder }>(`/orders/lookup?${new URLSearchParams({ order: n, email: email.trim() })}`);
      setOrder(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const digits = number.replace(/\D/g, "");
  return (
    <main className="sp-wrap">
      <Link to="/support" className="sp-back">
        ← Help &amp; support
      </Link>
      <h1>Order status</h1>
      <p className="sp-lead">Enter your order number (it's on your confirmation email, like #123) and the email you used at checkout.</p>

      <form className="sp-card sp-lookup" onSubmit={find}>
        <label>
          <span>Order number</span>
          <input
            className="sh-input"
            inputMode="numeric"
            autoComplete="off"
            placeholder="123"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
        </label>
        <label>
          <span>Email</span>
          <input
            className="sh-input"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <button type="submit" className="sh-btn" disabled={busy}>
          {busy ? "Looking…" : "Find my order"}
        </button>
        {error && (
          <p className="sp-lookup__error" role="alert">
            {error} Still stuck? Email <a href={`mailto:${SUPPORT_EMAIL}?subject=Order%20status`}>{SUPPORT_EMAIL}</a>.
          </p>
        )}
      </form>

      {order && <OrderCard order={order} />}
      {isOn("contactForm") && (
        <p className="sp-hint">
          Question about your order?{" "}
          <Link className="sp-write" to={`/support?${new URLSearchParams({ topic: "order", ...(digits && { order: digits }) })}#contact`}>
            Write to us
          </Link>
          .
        </p>
      )}
    </main>
  );
}

function OrderCard({ order: o }: { order: FoundOrder }) {
  const pickup = isPickupLookup(o);
  const st = statusWords(o);
  const link = o.trackingNumber ? trackingUrl(o.carrier, o.trackingNumber) : null;
  const where = [o.shipTo.city, o.shipTo.province, o.shipTo.country].filter(Boolean).join(", ");
  return (
    <section className="sp-card sp-order" aria-labelledby="sp-order-title" aria-live="polite">
      <div className="sp-order__head">
        <h2 id="sp-order-title">Order #{o.id}</h2>
        <span className={`sp-order__status is-${st.tone}`}>{st.label}</span>
      </div>
      <p className="sp-hint">
        Placed {dateLabel(o.createdAt)}
        {pickup ? " · pickup in Calgary" : where && ` · shipping to ${where}`}. {st.next}
      </p>

      {o.trackingNumber && (
        <p className="sp-order__track">
          {o.carrier ?? "Tracking"}:{" "}
          {link ? (
            <a href={link} target="_blank" rel="noreferrer">
              {o.trackingNumber} ↗
            </a>
          ) : (
            <b>{o.trackingNumber}</b>
          )}
        </p>
      )}

      <ul className="sp-order__items">
        {o.items.map((i, n) => (
          <li key={n}>
            {i.imageUrl ? <img {...photo(i.imageUrl, 96)} alt="" loading="lazy" /> : <span className="sp-order__noimg" />}
            <span>
              {i.name}
              {i.isPreorder && <small> · pre-order</small>}
            </span>
            <span className="sp-order__qty">
              {i.quantity} × {price(i.unitPriceCents)}
            </span>
          </li>
        ))}
      </ul>

      <dl className="sp-order__totals">
        <dt>Subtotal</dt>
        <dd>{price(o.subtotalCents)}</dd>
        {!!o.discountCents && (
          <>
            <dt>Discount{o.discountCode ? ` (${o.discountCode})` : ""}</dt>
            <dd>−{price(o.discountCents)}</dd>
          </>
        )}
        {o.freeShippingCode && (
          <>
            <dt>Code ({o.discountCode})</dt>
            <dd>Free shipping</dd>
          </>
        )}
        <dt>{pickup ? "Pickup in Calgary" : `Shipping (${o.shippingMethod})`}</dt>
        <dd>{o.shippingCents ? price(o.shippingCents) : "Free"}</dd>
        <dt>Tax</dt>
        <dd>{price(o.taxCents)}</dd>
        <dt>
          <b>Total</b>
        </dt>
        <dd>
          <b>{price(o.totalCents)}</b>
        </dd>
        {o.refundedCents > 0 && (
          <>
            <dt>Refunded</dt>
            <dd>{price(o.refundedCents)}</dd>
          </>
        )}
      </dl>

      <ol className="sp-order__timeline">
        {o.events.map((e, n) => (
          <li key={n}>
            <span>{dateLabel(e.at)}</span> {EVENT_LABEL[e.type] ?? e.type}
          </li>
        ))}
      </ol>
    </section>
  );
}
