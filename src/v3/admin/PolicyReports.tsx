import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Banner, Card, DataTable, type Column } from "../../components";
import { dayWords, shopWhen } from "./shopTime";

interface Group {
  directive: string;
  blocked: string;
  page: string;
  source: string;
  reportOnly: boolean;
  count: number;
  lastSeen: string;
  /** Expected, and blocked on purpose (docs/SECURITY.md, "Known gaps"). */
  known: boolean;
  /** The one row for what came after a day's limit of different reports. */
  other: boolean;
}
export interface PolicySummary {
  days: number;
  countingFrom: string | null;
  verdict: { kind: "nothing" | "known" | "look"; reason: string; clean: boolean };
  groups: Group[];
  unlisted: number;
  paidOrders: { square: number; paypal: number };
}

const num = (n: number) => n.toLocaleString("en-CA");
const orders = (n: number, name: string) => `${num(n)} paid ${name} order${n === 1 ? "" : "s"}`;

// Anyone on the internet can post a report, so its words are only ever shown as plain text: never a link, never a picture.
const COLUMNS: Column<Group>[] = [
  {
    key: "what",
    header: "What",
    width: "minmax(240px, 3fr)",
    render: (g) =>
      g.other ? (
        "More kinds than are kept in one day"
      ) : (
        <span style={{ overflowWrap: "anywhere" }}>
          {g.blocked}
          <span className="ad-muted ad-sm" style={{ display: "block" }}>
            {g.directive}
            {g.source && `, from ${g.source}`}
          </span>
        </span>
      ),
  },
  {
    key: "page",
    header: "Page",
    width: "minmax(120px, 1.5fr)",
    render: (g) => <span style={{ overflowWrap: "anywhere" }}>{g.page || "Any"}</span>,
  },
  { key: "kind", header: "Kind", width: "120px", render: (g) => (g.known ? "Expected" : g.reportOnly ? "Look at this" : "Was blocked") },
  { key: "count", header: "Times", width: "70px", align: "right", render: (g) => num(g.count) },
  { key: "last", header: "Last seen", width: "150px", render: (g) => shopWhen(g.lastSeen) },
];

/** docs/SECURITY.md, "Turning it on": what a clean week must include. Only what the shop's own numbers show is ticked. */
function checklist({ days, verdict, paidOrders }: PolicySummary): { label: string; done: boolean | null; note: string }[] {
  const order = (n: number, name: string) => (n ? orders(n, name) : "none in these days yet");
  return [
    { label: "A clean week on the live site", done: verdict.clean, note: verdict.clean ? `the last ${days} days` : "not yet" },
    { label: "A real card checkout", done: paidOrders.square > 0, note: order(paidOrders.square, "Square") },
    {
      label: "A PayPal checkout, if PayPal is on",
      done: paidOrders.paypal > 0,
      note: order(paidOrders.paypal, "PayPal"),
    },
    { label: "A Google Pay or Apple Pay checkout, if the shop offers them", done: null, note: "check by hand" },
    { label: "The home page playlist played", done: null, note: "check by hand" },
    { label: "The photo tools used: the Gleamshelf editor and the barcode scanner", done: null, note: "check by hand" },
  ];
}

/**
 * Admin > Settings, for the owner: what the website's security policy (Content-Security-Policy, scripts/csp.mjs) would block, and whether
 * the last week was clean enough to switch it on (docs/SECURITY.md). Nothing on a server that does not count the reports yet.
 */
export function PolicyReports() {
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["admin", "ops", "csp"],
    queryFn: () => api<PolicySummary>("/admin/ops/csp?days=7"),
    retry: false,
  });
  if (!data) {
    if (!error || (error as { status?: number }).status === 404) return null;
    return (
      <Card title="Security policy reports" padded>
        <p className="ad-muted ad-sm">Couldn't load the reports. Try again in a moment.</p>
      </Card>
    );
  }
  return (
    <Card
      title="Security policy reports"
      padded
      action={
        <button type="button" className="ad-link" disabled={isFetching} onClick={() => void refetch()}>
          Check again
        </button>
      }
    >
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        The website's security policy lists the addresses its pages may load from. For now it only reports what it would block, and blocks
        nothing. After a clean week it can be switched on. New reports show here within about a minute
        {data.countingFrom && `; counting since ${dayWords(data.countingFrom, { month: "short", day: "numeric", year: "numeric" })}`}.
      </p>
      <Banner tone={data.verdict.clean ? "success" : data.verdict.kind === "look" ? "error" : "info"}>{data.verdict.reason}</Banner>
      {data.groups.length > 0 && (
        <DataTable
          label="Security policy reports"
          columns={COLUMNS}
          rows={data.groups}
          rowKey={(g) => JSON.stringify([g.directive, g.blocked, g.page, g.source, g.reportOnly])}
          empty="Nothing was reported."
        />
      )}
      {data.unlisted > 0 && <p className="ad-muted ad-sm">And {num(data.unlisted)} more kinds, not listed.</p>}
      <div>
        <div className="ad-strong ad-sm">Before switching it on, the week must include</div>
        <ul className="ad-sm" style={{ listStyle: "none", margin: "6px 0 0", padding: 0, display: "grid", gap: 4 }}>
          {checklist(data).map(({ label, done, note }) => (
            <li key={label}>
              <span aria-hidden="true">{done ? "✓" : "○"}</span>
              <span className="sh-visually-hidden">{done ? "Done:" : "Not ticked:"}</span> {label}{" "}
              <span className="ad-muted">({note})</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
