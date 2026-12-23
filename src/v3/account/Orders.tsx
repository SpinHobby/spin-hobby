import { useCallback, useEffect, useState } from "react";
import { Banner, DataTable, Drawer, EmptyState, LineList, Skeleton, StatusBadge, type Column } from "@/components";
import { api } from "@/lib/api";
import { dateLabel, price, shortDate } from "../format";
import { photo } from "../photo";
import type { Address, Order, OrderDetail, OrderEvent, OrderStatus } from "../types";
import "./orders.scss";

const STATUS: Record<OrderStatus, { tone: "neutral" | "good" | "warn" | "bad" | "info"; label: string }> = {
  pending: { tone: "neutral", label: "PENDING" },
  paid: { tone: "warn", label: "TO SHIP" },
  fulfilled: { tone: "warn", label: "TO SHIP" },
  preorder_reserved: { tone: "info", label: "PRE-ORDER" },
  shipped: { tone: "good", label: "SHIPPED" },
  refunded: { tone: "neutral", label: "REFUNDED" },
  cancelled: { tone: "neutral", label: "CANCELLED" },
};

const EVENT_LABEL: Record<string, string> = {
  created: "Order placed",
  paid: "Paid",
  preorder_reserved: "Pre-order reserved",
  fulfilled: "Paid",
  shipped: "Shipped",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

function statusBadge(status: OrderStatus) {
  const st = STATUS[status] ?? STATUS.pending;
  return <StatusBadge tone={st.tone}>{st.label}</StatusBadge>;
}

function itemsLabel(o: Order) {
  const n = o.order_items?.length;
  if (!n) return "—";
  return `${n} item${n === 1 ? "" : "s"}`;
}

/** A shipping address as one line ("200 Bay St, Toronto, ON, M5J 2J2, CA"), or "—" without one. */
function addressLine(a?: Address | null) {
  if (!a) return "—";
  return [
    a.address1 ?? a.address?.primary,
    a.address2 ?? a.address?.secondary,
    [a.city, a.province].filter(Boolean).join(", "),
    a.postalCode,
    a.country,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The signed-in shopper's orders: a list (newest first) and a drawer with one order's full detail. */
export function Orders() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    api<{ items: Order[] }>("/orders")
      .then((res) => setOrders(res.items))
      .catch((e: Error) => setError(e.message || "Your orders couldn't be loaded."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => load(), [load]);

  const columns: Column<Order>[] = [
    { key: "id", header: "Order", width: "90px", render: (o) => <span className="ui-strong">#{o.id}</span> },
    { key: "placed", header: "Date", width: "1fr", render: (o) => <span className="ui-text2">{shortDate(o.created_at)}</span> },
    { key: "items", header: "Items", width: "1fr", render: (o) => <span className="ui-text2">{itemsLabel(o)}</span> },
    {
      key: "total",
      header: "Total",
      width: "110px",
      align: "right",
      render: (o) => <span className="ui-strong">{price(o.total_cents)}</span>,
    },
    { key: "status", header: "Status", width: "120px", render: (o) => statusBadge(o.status) },
  ];

  if (error) {
    return (
      <Banner tone="error" action={{ label: "Retry", onClick: load }}>
        {error}
      </Banner>
    );
  }

  if (loading) {
    return (
      <div className="acct-orders__skeletons">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} height={56} />
        ))}
      </div>
    );
  }

  const rows = orders ?? [];
  if (!rows.length) {
    return <EmptyState title="No orders yet">Orders you place will show up here.</EmptyState>;
  }
  const open = rows.find((o) => o.id === openId) ?? null;

  return (
    <>
      <div className="acct-orders__table">
        <DataTable
          label="Orders"
          columns={columns}
          rows={rows}
          rowKey={(o) => o.id}
          onRowClick={(o) => setOpenId(o.id)}
          selectedKey={openId}
          empty="No orders yet."
        />
      </div>
      <div className="acct-orders__lines">
        <LineList
          rows={rows}
          rowKey={(o) => o.id}
          id={(o) => `#${o.id}`}
          main={(o) => (
            <>
              <span>{shortDate(o.created_at)}</span>
              {!!o.order_items?.length && <span className="ui-muted ui-sm"> · {itemsLabel(o)}</span>}
            </>
          )}
          value={(o) => (
            <span className="acct-orders__line-value">
              {statusBadge(o.status)}
              <span className="ui-strong">{price(o.total_cents)}</span>
            </span>
          )}
          onClick={(o) => setOpenId(o.id)}
          empty="No orders yet."
        />
      </div>
      {open && <OrderDrawer key={open.id} order={open} onClose={() => setOpenId(null)} />}
    </>
  );
}

function OrderDrawer({ order, onClose }: { order: Order; onClose: () => void }) {
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    api<{ order: OrderDetail }>(`/orders/${order.id}`)
      .then((res) => setDetail(res.order))
      .catch((e: Error) => setError(e.message || "This order couldn't be loaded."))
      .finally(() => setLoading(false));
  }, [order.id]);

  useEffect(() => load(), [load]);

  return (
    <Drawer title={`Order #${order.id}`} onClose={onClose}>
      <div className="ui-between acct-orders__drawer-head">
        {statusBadge(order.status)}
        <span className="ui-muted ui-sm">{shortDate(order.created_at)}</span>
      </div>

      {error ? (
        <Banner tone="error" action={{ label: "Retry", onClick: load }}>
          {error}
        </Banner>
      ) : loading || !detail ? (
        <div className="acct-orders__skeletons">
          <Skeleton height={64} />
          <Skeleton height={140} />
          <Skeleton height={90} />
        </div>
      ) : (
        <>
          <section>
            <div className="ui-label">Items</div>
            {detail.order_items.map((it) => (
              <div key={it.id} className="acct-orders__item">
                <div className={`sh-thumb ${it.image_url ? "" : "sh-ph sh-ph--xs"}`} style={{ width: 44, height: 44 }}>
                  {it.image_url && <img {...photo(it.image_url, 88)} alt="" loading="lazy" />}
                </div>
                <span className="acct-orders__item-name">
                  {it.name}
                  {it.is_preorder && <small> · pre-order</small>}
                </span>
                <span className="ui-muted">× {it.quantity}</span>
                <span className="ui-strong">{price(it.unit_price_cents * it.quantity)}</span>
              </div>
            ))}
          </section>

          <section>
            <div className="ui-label">Shipping address</div>
            <div className="ui-text2">{addressLine(detail.shipping_address)}</div>
          </section>

          <section className="acct-orders__totals">
            <div className="ui-between">
              <span>Subtotal</span>
              <span>{price(detail.subtotal_cents)}</span>
            </div>
            {!!detail.discount_cents && (
              <div className="ui-between">
                <span>Discount{detail.discount_code ? ` (${detail.discount_code})` : ""}</span>
                <span>−{price(detail.discount_cents)}</span>
              </div>
            )}
            <div className="ui-between">
              <span>Shipping ({detail.shipping_method === "express" ? "Express" : "Standard"})</span>
              <span>{detail.shipping_cents ? price(detail.shipping_cents) : "Free"}</span>
            </div>
            {detail.tax_cents > 0 && (
              <div className="ui-between">
                <span>Tax</span>
                <span>{price(detail.tax_cents)}</span>
              </div>
            )}
            <div className="ui-between acct-orders__total">
              <span>Total</span>
              <span>{price(detail.total_cents)}</span>
            </div>
          </section>

          {detail.status === "shipped" && detail.tracking_number && (
            <section className="acct-orders__tracking">
              Shipped with <b>{detail.carrier ?? "carrier"}</b> · {detail.tracking_number}
            </section>
          )}

          <section>
            <div className="ui-label">Status history</div>
            <ol className="acct-orders__timeline">
              {detail.order_events.map((e: OrderEvent) => (
                <li key={e.id}>
                  <span className="ui-muted ui-sm">{dateLabel(e.created_at)}</span> {EVENT_LABEL[e.event_type] ?? e.event_type}
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </Drawer>
  );
}
