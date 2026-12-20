import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import {
  Banner,
  Button,
  DataTable,
  Dialog,
  FilterChips,
  FormRow,
  Pagination,
  SearchInput,
  TextField,
  Toolbar,
  type Column,
} from "../../components";
import { isOn } from "../../features";
import { api, apiFile } from "../../lib/api";
import { money } from "../format";
import type { Order } from "../types";
import { customerName, type AdminData } from "./data";
import { inUse } from "./inUse";
import { announceToShip, markOrdersSeen, ORDERS_REFRESH_MS, showOrderInAddress, takeLinkedOrder } from "./orderWatch";
import { shopDate, shopDay } from "./shopTime";
import { refundedOf, shippedTabLabel, stageBadge } from "./orderStage";
import { OrderDrawer, type Ctx } from "./Screens";
import { PaymentMark } from "./PaymentWords";
import "./ordersScreen.scss";

/*
 * Admin > Orders for a busy week. The list comes from the server a page at a time (GET /admin/orders: the tab, the search and the page),
 * so every order can be reached, not just the newest 100, and each tab's count covers them all. While this admin window is in use it
 * looks again about once a minute, quietly, unless an order or a dialog is open. Orders can be ticked across pages and their packing
 * slips printed as one document; the owner can export a period as a CSV. /admin#Orders/1234 opens order #1234.
 */

/** The tabs: what staff see, and the server's name for each. "To pick up" only while pickup is offered. */
const TABS: [label: string, view: string][] = [
  ["All", "all"],
  ["To ship", "to-ship"],
  ...(isOn("localPickup") ? ([["To pick up", "to-pick-up"]] as [string, string][]) : []),
  ["Pre-order", "preorder"],
  [shippedTabLabel(isOn("localPickup")), "shipped"],
  ["Refunded / cancelled", "refunded"], // a cancelled order is a refunded one; its row says Cancelled
];
const viewOf = (tab: string) => TABS.find(([label]) => label === tab)?.[1] ?? "all";

const PAGE_SIZE = 50;
/** The most slips printed in one go (the server's limit too). */
const MAX_SLIPS = 100;

interface OrdersPage {
  items: Order[];
  total: number;
  counts?: Record<string, number>;
  asOf?: string;
  /** Orders paid just before `asOf` that this answer already shows (for the "new" badge). */
  recentPaid?: number[];
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export function OrdersScreen({ ctx }: { ctx: Ctx }) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(""); // the query, once typing pauses
  const [page, setPage] = useState(1);
  const [list, setList] = useState<OrdersPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  /** An order opened by its address or from the dashboard that is not on this page. */
  const [extra, setExtra] = useState<Order | null>(null);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [printing, setPrinting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const view = viewOf(ctx.orderTab);

  // ---- loading a page; `quiet` keeps what is shown until the answer comes (the minute refresh, after a change)
  const seq = useRef(0);
  const load = useCallback(
    async (quiet = false) => {
      const mine = ++seq.current;
      if (!quiet) setLoading(true);
      const params = new URLSearchParams({ view, limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) });
      if (search) params.set("q", search);
      try {
        const res = await api<OrdersPage>(`/admin/orders?${params}`);
        if (mine !== seq.current) return; // a newer request (another tab or page) answers instead
        setList(res);
        setFailed(null);
        if (res.asOf) markOrdersSeen(res.asOf, res.recentPaid);
        if (!search && res.counts?.["to-ship"] !== undefined) announceToShip(res.counts["to-ship"]);
      } catch (e) {
        if (mine !== seq.current) return;
        // a missed quiet refresh just waits for the next minute; a page, tab or search that failed must not leave the last
        // page's rows under the new page number
        if (!quiet) {
          setFailed(errMsg(e));
          setList((l) => (l ? { ...l, items: [], total: 0 } : l));
        }
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [view, page, search],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // the search waits for a pause in typing, and starts again from the first page
  useEffect(() => {
    const t = window.setTimeout(() => {
      const next = query.trim();
      if (next === search) return;
      setSearch(next);
      setPage(1);
      setSelected(new Set()); // ticks are kept across pages, not across searches: what prints is what was in view
    }, 300);
    return () => window.clearTimeout(t);
  }, [query, search]);

  // ---- about once a minute, while this window is in use and nothing is open on top of the list
  const busy = useRef(false);
  useEffect(() => {
    busy.current = openId !== null || exporting || printing;
  }, [openId, exporting, printing]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (inUse() && !busy.current) void load(true);
    }, ORDERS_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  // ---- opening one order: from its address (/admin#Orders/1234), from the dashboard, or by clicking a row
  const openOrder = useCallback(async (id: number) => {
    setOpenId(id);
    showOrderInAddress(id);
    try {
      setExtra((await api<{ order: Order }>(`/admin/orders/${id}`)).order);
    } catch (e) {
      setOpenId(null);
      showOrderInAddress(null);
      ctx.flash(`Order #${id}: ${errMsg(e)}`);
    }
    // ctx.flash is the toast's, stable for the page's life
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const linked = takeLinkedOrder();
    if (linked) void openOrder(linked);
    const fromDashboard = (e: Event) => void openOrder((e as CustomEvent<number>).detail);
    window.addEventListener("ad:open-order", fromDashboard);
    return () => window.removeEventListener("ad:open-order", fromDashboard);
  }, [openOrder]);
  const closeOrder = () => {
    setOpenId(null);
    setExtra(null);
    showOrderInAddress(null);
    void load(true); // a ship or refund may move it to another tab
  };

  const rows = list?.items ?? [];
  const open = rows.find((o) => o.id === openId) ?? (extra?.id === openId ? extra : null);

  /** The drawer changes an order through ctx.setData (the old shared list): the same change is made to this page and the open order. */
  const drawerCtx: Ctx = {
    ...ctx,
    setData: (next: SetStateAction<AdminData>) => {
      ctx.setData(next);
      if (typeof next !== "function") return;
      const patch = (orders: Order[]) => next({ ...ctx.data, orders }).orders;
      setList((l) => (l ? { ...l, items: patch(l.items) } : l));
      setExtra((o) => (o ? (patch([o])[0] ?? o) : o));
    },
  };

  // ---- packing slips for the ticked orders, one document, one slip per sheet, oldest paid first (the server orders them)
  const printSlips = async () => {
    const ids = [...selected].map(Number);
    if (ids.length > MAX_SLIPS) {
      ctx.flash(`Print at most ${MAX_SLIPS} slips at a time`);
      return;
    }
    const win = window.open("", "_blank");
    if (!win) {
      ctx.flash("Allow pop-ups to open the packing slips");
      return;
    }
    setPrinting(true);
    try {
      const { html } = await api<{ html: string }>(`/admin/orders/packing-slips?ids=${ids.join(",")}`);
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      win.print();
    } catch (e) {
      win.close();
      ctx.flash(errMsg(e));
    } finally {
      setPrinting(false);
    }
  };

  const columns: Column<Order>[] = [
    {
      key: "id",
      header: "Order",
      width: "80px",
      render: (o) => (
        <>
          <span style={{ fontWeight: 800 }}>#{o.id}</span>
          {/* on a phone the Status column is off screen: the payment's mark is repeated here (ordersScreen.scss) */}
          <span className="ad-orders-mark">
            <PaymentMark o={o} short />
          </span>
        </>
      ),
    },
    {
      key: "customer",
      header: "Customer",
      width: "1.6fr",
      render: (o) => (
        <>
          <div className="ui-ellipsis" style={{ fontWeight: 600 }}>
            {customerName(o)}
          </div>
          <div className="ui-muted ui-sm ui-ellipsis">{o.billing_email}</div>
        </>
      ),
    },
    {
      key: "items",
      header: "Items",
      width: "1.4fr",
      render: (o) => (
        <span className="ui-text2 ui-ellipsis" style={{ display: "block" }}>
          {(o.order_items ?? []).map((i) => i.name).join(", ") || "—"}
        </span>
      ),
    },
    { key: "placed", header: "Placed", width: "110px", render: (o) => <span className="ui-text2">{shopDate(o.created_at)}</span> },
    {
      key: "pay",
      header: "Pay",
      width: "80px",
      render: (o) => <span className="ui-text2 ui-sm">{o.provider === "square" ? "Square" : "PayPal"}</span>,
    },
    {
      key: "status",
      header: "Status",
      width: "150px",
      render: (o) => {
        const st = stageBadge(o); // the server's one status for the order (orderStage.ts)
        return (
          // the stage, and under it a payment that is unanswered or that arrived after a cancel (PaymentWords.tsx)
          <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
            <span className="sh-badge" style={{ background: st.bg, color: st.fg }}>
              {st.label}
            </span>
            <PaymentMark o={o} />
          </span>
        );
      },
    },
    {
      key: "total",
      header: "Total",
      width: "130px",
      align: "right",
      render: (o) => (
        <>
          <div style={{ fontWeight: 800 }}>{money(o.total_cents)}</div>
          {refundedOf(o) > 0 && <div className="ui-muted ui-sm">−{money(refundedOf(o))} refunded</div>}
        </>
      ),
    },
  ];

  const counts = list?.counts;
  return (
    <>
      <Toolbar>
        <SearchInput label="Search orders" placeholder="Search order #, email or name…" value={query} onChange={setQuery} />
        <FilterChips
          label="Order status"
          value={TABS.some(([label]) => label === ctx.orderTab) ? ctx.orderTab : "All"}
          onChange={(tab) => {
            ctx.setOrderTab(tab);
            setPage(1);
            setSelected(new Set()); // and not across tabs
          }}
          options={TABS.map(([label, key]) => ({ key: label, label, count: counts?.[key] ?? 0 }))}
        />
      </Toolbar>
      <div className="ad-orders-actions">
        <span className="ui-muted ui-sm" aria-live="polite">
          {selected.size ? `${selected.size} selected` : "Tick orders to print their packing slips together"}
        </span>
        {selected.size > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        )}
        <span className="ad-orders-actions__end">
          {ctx.isOwner && (
            <Button variant="ghost" size="sm" onClick={() => setExporting(true)}>
              Export CSV
            </Button>
          )}
          <Button size="sm" onClick={printSlips} loading={printing} disabled={!selected.size}>
            {selected.size ? `Print ${selected.size} packing slip${selected.size === 1 ? "" : "s"}` : "Print packing slips"}
          </Button>
        </span>
      </div>
      {failed && (
        <Banner tone="error" action={{ label: "Try again", onClick: () => void load() }}>
          The orders could not load: {failed}
        </Banner>
      )}
      <DataTable
        label="Orders"
        columns={columns}
        rows={rows}
        rowKey={(o) => o.id}
        onRowClick={(o) => {
          setOpenId(o.id);
          showOrderInAddress(o.id);
        }}
        selectedKey={openId}
        selection={selected}
        onSelectionChange={setSelected}
        loading={loading}
        minWidth={820}
        roomy
        empty={
          failed
            ? "The orders could not load."
            : search || view !== "all"
              ? "No orders in this view."
              : "No orders yet. Paid web orders appear here automatically."
        }
      />
      <Pagination page={page} pageSize={PAGE_SIZE} total={list?.total ?? 0} onPage={setPage} label="Order pages" />
      {open && <OrderDrawer key={open.id} ctx={drawerCtx} o={open} onClose={closeOrder} />}
      {exporting && <ExportDialog flash={ctx.flash} onClose={() => setExporting(false)} />}
    </>
  );
}

/** The owner's CSV of the orders paid in a period (Calgary days, both included), for bookkeeping. */
function ExportDialog({ flash, onClose }: { flash: (m: string) => void; onClose: () => void }) {
  const today = shopDay();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);
  const wrong = !from || !to ? "Choose both days" : from > to ? "The last day is before the first" : undefined;

  const download = async () => {
    setBusy(true);
    try {
      const { blob } = await apiFile(
        `/admin/orders/export.csv?from=${from}&to=${to}`,
        {},
        { fallbackError: "The orders could not be exported.", retryOn401: true },
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `spin-hobby-orders-${from}-to-${to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onClose();
    } catch (e) {
      flash(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Export orders"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={download} loading={busy} disabled={!!wrong}>
            Download CSV
          </Button>
        </>
      }
    >
      <p className="ui-muted ui-sm" style={{ marginTop: 0 }}>
        Orders paid on these days (Calgary time): number, date, status, buyer, destination, items, each amount, payment and tracking.
      </p>
      <FormRow>
        <TextField label="First day" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="Last day" type="date" value={to} max={today} error={wrong} onChange={(e) => setTo(e.target.value)} />
      </FormRow>
    </Dialog>
  );
}
