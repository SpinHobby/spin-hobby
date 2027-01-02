import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Banner, Button, DataTable, Drawer, EmptyState, LineList, Skeleton, StatusBadge, type Column } from "@/components";
import { api, getSession } from "@/lib/api";
import { errorMessage } from "@/lib/query";
import { dateLabel, price, shortDate } from "../format";
import { photo } from "../photo";
import { isPickupLookup } from "../support/orderStatusPickup";
import { EVENT_LABEL, trackingUrl, type StatusWords } from "../support/orderWords";
import type { Order, OrderDetail } from "../types";
import { addressLine, collectorName, orderWords, partRefundCents } from "./orderView";
import "./orders.scss";

const TONE: Record<StatusWords["tone"], "neutral" | "good" | "warn"> = { wait: "warn", good: "good", done: "neutral" };

function statusBadge(order: Order) {
  const words = orderWords(order);
  return <StatusBadge tone={TONE[words.tone]}>{words.label}</StatusBadge>;
}

/** How many orders are listed at first, and how many more each press of "Show more orders" brings. */
const STEP = 25;

const orderNumber = (order: Order) => (
  <span className="ui-strong" data-order={order.id}>
    #{order.id}
  </span>
);

/** The list's total, with what went back under it when only part of the order was refunded. */
function listTotal(order: Order) {
  const refunded = partRefundCents(order);
  return (
    <span className="acct-orders__list-total">
      <span className="ui-strong">{price(order.total_cents)}</span>
      {refunded > 0 && <span className="ui-muted ui-sm">{price(refunded)} refunded</span>}
    </span>
  );
}

/** Saved answers are kept per shopper, so signing in as someone else never shows the last person's orders. */
const ordersKey = () => ["orders", "account", getSession()?.user.id ?? null];

/** The signed-in shopper's orders: a list (newest first) and a drawer with one order's full detail. */
export function Orders() {
  const [openId, setOpenId] = useState<number | null>(null);
  const [shown, setShown] = useState(STEP);
  const list = useRef<HTMLDivElement>(null);
  // the last press takes the button away: keyboard focus then goes on to the first order it brought, not to the top of the page
  const firstNew = useRef<number | null>(null);
  useEffect(() => {
    if (firstNew.current === null) return;
    // the order is in both lists, the table and the phone's lines; the hidden one takes no focus
    for (const el of list.current?.querySelectorAll(`[data-order="${firstNew.current}"]`) ?? [])
      el.closest<HTMLElement>("button, [tabindex]")?.focus({ preventScroll: true });
    firstNew.current = null;
  }, [shown]);
  const orders = useQuery({ queryKey: ordersKey(), queryFn: () => api<{ items: Order[] }>("/orders").then((r) => r.items) });

  const columns: Column<Order>[] = [
    { key: "id", header: "Order", width: "90px", render: (o) => orderNumber(o) },
    { key: "placed", header: "Date", width: "1fr", render: (o) => <span className="ui-text2">{shortDate(o.created_at)}</span> },
    { key: "total", header: "Total", width: "160px", align: "right", render: listTotal },
    { key: "status", header: "Status", width: "170px", render: (o) => statusBadge(o) },
  ];

  if (!orders.data) {
    if (orders.error && !orders.isFetching) {
      return (
        <Banner tone="error" action={{ label: "Retry", onClick: () => void orders.refetch() }}>
          {errorMessage(orders.error) || "Your orders couldn't be loaded."}
        </Banner>
      );
    }
    return (
      <div className="acct-orders__skeletons">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} height={56} />
        ))}
      </div>
    );
  }

  const rows = orders.data;
  if (!rows.length) {
    return <EmptyState title="No orders yet">Orders you place will show up here.</EmptyState>;
  }
  const open = rows.find((o) => o.id === openId) ?? null;
  const listed = rows.slice(0, shown);
  const showMore = () => {
    if (shown + STEP >= rows.length) firstNew.current = rows[shown]?.id ?? null;
    setShown(shown + STEP);
  };

  return (
    <div ref={list}>
      <div className="acct-orders__table">
        <DataTable
          label="Orders"
          columns={columns}
          rows={listed}
          rowKey={(o) => o.id}
          onRowClick={(o) => setOpenId(o.id)}
          selectedKey={openId}
          empty="No orders yet."
        />
      </div>
      <div className="acct-orders__lines">
        <LineList
          rows={listed}
          rowKey={(o) => o.id}
          id={(o) => <span data-order={o.id}>#{o.id}</span>}
          main={(o) => shortDate(o.created_at)}
          value={(o) => (
            <span className="acct-orders__line-value">
              {statusBadge(o)}
              {listTotal(o)}
            </span>
          )}
          onClick={(o) => setOpenId(o.id)}
          empty="No orders yet."
        />
      </div>
      {rows.length > shown && (
        <div className="acct-orders__more">
          <Button onClick={showMore}>Show more orders</Button>
        </div>
      )}
      {open && <OrderDrawer key={open.id} order={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function OrderDrawer({ order, onClose }: { order: Order; onClose: () => void }) {
  const query = useQuery({
    queryKey: [...ordersKey(), order.id],
    queryFn: () => api<{ order: OrderDetail }>(`/orders/${order.id}`).then((r) => r.order),
  });
  // staff opening an order of their own get it without its stage: the list's row has it
  const detail = query.data && { ...order, ...query.data };

  return (
    <Drawer title={`Order #${order.id}`} onClose={onClose}>
      <div className="ui-between acct-orders__drawer-head">
        {statusBadge(detail ?? order)}
        <span className="ui-muted ui-sm">{shortDate(order.created_at)}</span>
      </div>

      {detail ? (
        <OrderDetails order={detail} />
      ) : query.error && !query.isFetching ? (
        <Banner tone="error" action={{ label: "Retry", onClick: () => void query.refetch() }}>
          {errorMessage(query.error) || "This order couldn't be loaded."}
        </Banner>
      ) : (
        <div className="acct-orders__skeletons">
          <Skeleton height={64} />
          <Skeleton height={140} />
          <Skeleton height={90} />
        </div>
      )}
    </Drawer>
  );
}

function OrderDetails({ order: o }: { order: OrderDetail }) {
  const pickup = isPickupLookup({ delivery: o.delivery_method ?? undefined });
  const { next } = orderWords(o);
  const refunded = o.refunded_cents ?? 0;
  const link = o.tracking_number ? trackingUrl(o.carrier, o.tracking_number) : null;
  const collector = collectorName(o.shipping_address);

  return (
    <>
      {next && <p className="ui-text2 acct-orders__next">{next}</p>}

      {o.tracking_number && (
        <section className="acct-orders__tracking">
          {o.carrier ?? "Tracking"}:{" "}
          {link ? (
            <a href={link} target="_blank" rel="noreferrer">
              {o.tracking_number} ↗
            </a>
          ) : (
            <b>{o.tracking_number}</b>
          )}
        </section>
      )}

      <section>
        <div className="ui-label">Items</div>
        {o.order_items.map((it) => (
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
        <div className="ui-label">{pickup ? "Pickup" : "Shipping address"}</div>
        <div className="ui-text2">
          {pickup ? `Pickup in Calgary${collector ? ` by ${collector}` : ""}` : addressLine(o.shipping_address)}
        </div>
      </section>

      <section className="acct-orders__totals">
        <div className="ui-between">
          <span>Subtotal</span>
          <span>{price(o.subtotal_cents)}</span>
        </div>
        {!!o.discount_cents && (
          <div className="ui-between">
            <span>Discount{o.discount_code ? ` (${o.discount_code})` : ""}</span>
            <span>−{price(o.discount_cents)}</span>
          </div>
        )}
        {o.free_shipping_code && (
          <div className="ui-between">
            <span>Code ({o.discount_code})</span>
            <span>Free shipping</span>
          </div>
        )}
        <div className="ui-between">
          <span>{pickup ? "Pickup in Calgary" : `Shipping (${o.shipping_method === "express" ? "Express" : "Standard"})`}</span>
          <span>{o.shipping_cents ? price(o.shipping_cents) : "Free"}</span>
        </div>
        {o.tax_cents > 0 && (
          <div className="ui-between">
            <span>Tax</span>
            <span>{price(o.tax_cents)}</span>
          </div>
        )}
        <div className="ui-between acct-orders__total">
          <span>Total</span>
          <span>{price(o.total_cents)}</span>
        </div>
        {refunded > 0 && (
          <div className="ui-between">
            <span>Refunded</span>
            <span>{price(refunded)}</span>
          </div>
        )}
      </section>

      <section>
        <div className="ui-label">Status history</div>
        <ol className="acct-orders__timeline">
          {/* staff opening their own order get its whole history from the API: only a shopper's steps show here */}
          {o.order_events
            .filter((e) => EVENT_LABEL[e.event_type])
            .map((e) => (
              <li key={e.id}>
                <span className="ui-muted ui-sm">{dateLabel(e.created_at)}</span> {EVENT_LABEL[e.event_type]}
              </li>
            ))}
        </ol>
      </section>
    </>
  );
}
