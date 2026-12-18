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
 * "Not recorded" so the columns add up to the dashboard's totals.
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
      width: "minmax(180px, 2fr)",
      render: (row) => nameOf(view, row),
    },
    { key: "visits", header: "Visits", width: "80px", align: "right", render: (row) => num(row.visits) },
    { key: "views", header: "Product views", width: "110px", align: "right", render: (row) => num(row.productViews) },
    { key: "carts", header: "Add to cart", width: "100px", align: "right", render: (row) => num(row.addToCarts) },
    { key: "checkouts", header: "Checkouts", width: "100px", align: "right", render: (row) => num(row.checkouts) },
    { key: "orders", header: "Paid orders", width: "100px", align: "right", render: (row) => num(row.orders) },
    { key: "revenue", header: "Revenue", width: "120px", align: "right", render: (row) => money(row.revenueCents) },
  ];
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
        cookies); the server keeps daily counts per source and the source on each order. Browsers that ask not to be tracked send nothing,
        and their orders show as "Not recorded".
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
              { label: "Paid orders", value: r ? num(r.totals.orders) : "…" },
              { label: "Revenue", value: r ? money(r.totals.revenueCents) : "…", note: "Orders not refunded in full" },
            ]}
          />
          <div style={{ margin: "16px 0 8px" }}>
            <Tabs
              label="Split by"
              variant="pills"
              value={view}
              onChange={setView}
              items={[
                { key: "source", label: "By source" },
                { key: "campaign", label: "By campaign" },
                { key: "landing", label: "By landing page" },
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
            minWidth={820}
          />
        </>
      )}
    </Card>
  );
}
