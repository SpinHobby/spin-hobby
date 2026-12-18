import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { money } from "../format";
import { Card, DataTable, EmptyState, SegmentedControl, Stats, Tabs, type Column } from "../../components";

/** One line of GET /admin/analytics/sources: the funnel steps, then paid orders and their revenue in cents. */
interface SourceRow {
  source?: string;
  medium?: string;
  campaign?: string;
  landing?: string;
  visits: number;
  productViews: number;
  addToCarts: number;
  checkouts: number;
  orders: number;
  revenueCents: number;
}
interface SourceReport {
  days: number;
  from: string;
  to: string;
  /** The first day sources were counted (null before any); paid orders before it are left out of the report. */
  countingFrom: string | null;
  totals: SourceRow;
  bySource: SourceRow[];
  byCampaign: SourceRow[];
  byLanding: SourceRow[];
}

type Window = "7" | "30" | "90";
type View = "source" | "campaign" | "landing";

const SOURCE_NAMES: Record<string, string> = {
  instagram: "Instagram",
  discord: "Discord",
  google: "Google",
  bing: "Bing",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  reddit: "Reddit",
  ebay: "eBay",
  email: "Email",
  direct: "Direct (typed in, bookmarks, apps)",
  other: "Other sites",
  unknown: "Not recorded",
};
const LANDING_NAMES: Record<string, string> = {
  home: "Home page",
  section: "A section or category",
  series: "A series page",
  product: "A product page",
  events: "Events page",
  other: "Another page",
};

const num = (n: number) => n.toLocaleString("en-CA");
const nameOf = (view: View, r: SourceRow) => {
  if (view === "landing") return LANDING_NAMES[r.landing ?? ""] ?? r.landing;
  const source = SOURCE_NAMES[r.source ?? ""] ?? r.source;
  if (view === "source") return source;
  return [source, r.medium, r.campaign].filter(Boolean).join(" · ");
};

/**
 * Admin > Dashboard, owner only: where sales come from. Visits, the shopping steps, paid orders and revenue over a window, by the
 * source the visit came from (Instagram, Google, email...), by campaign (the utm tags on the shop's own links) and by the kind of
 * page the visit landed on. The counts are anonymous (src/lib/attribution.ts); orders the website couldn't tag show as
 * "Not recorded". Paid orders count only from the day the shop began counting sources, so older orders don't pile up there.
 */
export function SalesBySource() {
  const [days, setDays] = useState<Window>("30");
  const [view, setView] = useState<View>("source");
  const report = useQuery({
    queryKey: ["admin", "analytics", "sources", days],
    queryFn: () => api<SourceReport>(`/admin/analytics/sources?days=${days}`),
  });
  const r = report.data;
  const rows = r ? (view === "source" ? r.bySource : view === "campaign" ? r.byCampaign : r.byLanding) : [];
  const columns: Column<SourceRow>[] = [
    {
      key: "name",
      header: view === "source" ? "Source" : view === "campaign" ? "Source · medium · campaign" : "Landed on",
      width: "minmax(96px, 2fr)",
      render: (row) => nameOf(view, row),
    },
    // the two numbers that matter most come first, so they show on a phone without scrolling sideways
    { key: "orders", header: "Orders", width: "72px", align: "right", render: (row) => num(row.orders) },
    { key: "revenue", header: "Revenue", width: "88px", align: "right", render: (row) => money(row.revenueCents) },
    { key: "visits", header: "Visits", width: "80px", align: "right", render: (row) => num(row.visits) },
    { key: "views", header: "Product views", width: "110px", align: "right", render: (row) => num(row.productViews) },
    { key: "carts", header: "Add to cart", width: "100px", align: "right", render: (row) => num(row.addToCarts) },
    { key: "checkouts", header: "Checkouts", width: "100px", align: "right", render: (row) => num(row.checkouts) },
  ];
  // counting began inside this window: say so, since paid orders before that day are left out
  const startedLate = r?.countingFrom && r.countingFrom > r.from ? r.countingFrom : null;
  const empty =
    view === "campaign" ? (
      <EmptyState>
        No visits from tagged links in these days. Add utm_source and utm_campaign to the links you post (for example{" "}
        {"?utm_source=instagram&utm_campaign=otakuthon-2026"}) and they show here.
      </EmptyState>
    ) : (
      <EmptyState>No visits or paid orders in these days yet.</EmptyState>
    );
  return (
    <Card title="Where sales come from" padded>
      <p className="ad-muted ad-sm" style={{ margin: "0 0 12px" }}>
        Counts only, never who. The browser keeps the visit's source, campaign and first page for that tab only (sessionStorage, no
        cookies); the server keeps daily counts per source and the source on each order. "Not recorded": orders from browsers that ask not
        to be tracked, from an older version of the site, or placed without a source.
        {startedLate ? ` Sources were first counted on ${startedLate}; paid orders before that day are left out.` : ""}
      </p>
      <div style={{ margin: "0 0 12px" }}>
        <SegmentedControl
          label="Window"
          size="sm"
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "7 days" },
            { value: "30", label: "30 days" },
            { value: "90", label: "90 days" },
          ]}
        />
      </div>
      {report.error ? (
        <p className="ad-muted ad-sm">Couldn't load the report. Try again in a moment.</p>
      ) : (
        <>
          <Stats
            items={[
              { label: "Visits", value: r ? num(r.totals.visits) : "…", note: r ? `${r.from} to ${r.to}` : undefined },
              { label: "Paid orders", value: r ? num(r.totals.orders) : "…", note: "Includes orders refunded later" },
              {
                label: "Revenue",
                value: r ? money(r.totals.revenueCents) : "…",
                note: "Order totals with tax and shipping, not refunded in full",
              },
            ]}
          />
          <div style={{ margin: "16px 0 8px" }}>
            <Tabs
              label="Split by"
              variant="pills"
              value={view}
              onChange={setView}
              items={[
                { key: "source", label: "Source" },
                { key: "campaign", label: "Campaign" },
                { key: "landing", label: "Landing page" },
              ]}
            />
          </div>
          <DataTable
            label={`Where sales come from, ${view}`}
            columns={columns}
            rows={rows}
            rowKey={(row) => `${row.source}|${row.medium}|${row.campaign}|${row.landing}`}
            loading={report.isPending}
            empty={empty}
            minWidth={600}
          />
        </>
      )}
    </Card>
  );
}
