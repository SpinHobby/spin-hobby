import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { isTestOn, type TrafficTest } from "../../lib/experiments";
import { Banner, Card, DataTable, SegmentedControl, type Column } from "../../components";
import { dayWords } from "./shopTime";
import { MIN_CARTS, MIN_VISITS, perHundredVisits, tooSmall, type VersionRow } from "./trafficNumbers";

interface TestReport {
  from: string;
  tests: { test: string; countingFrom: string | null; versions: VersionRow[] }[];
}
type Window = "7" | "30" | "90";

const TESTS: { key: TrafficTest; title: string; about: string; names: Record<VersionRow["version"], string> }[] = [
  {
    key: "box_art",
    title: "Box art behind the main photo",
    about: "Products set to show on their box art. Products on plain white or a library background look the same in both versions.",
    names: { a: "Box art", b: "Shop background" },
  },
  {
    key: "banner_rotation",
    title: "Rotating banner",
    about: "The home page banner. Every visit counts, also one that never opened the home page.",
    names: { a: "Moves by itself", b: "Stays until moved" },
  },
];

const num = (n: number) => n.toLocaleString("en-CA");
const step = (row: VersionRow, count: number) => {
  const rate = perHundredVisits(count, row.visits);
  return (
    <>
      {num(count)}
      {rate && <div className="ad-muted ad-sm">{rate} per 100 visits</div>}
    </>
  );
};

/**
 * Admin > Dashboard: the traffic tests that are switched on (src/lib/experiments.ts), each with its two versions side by side. Nothing,
 * and no request, while none is on.
 */
export function TrafficTests() {
  const [days, setDays] = useState<Window>("30");
  const running = TESTS.filter((t) => isTestOn(t.key));
  const report = useQuery({
    queryKey: ["admin", "analytics", "tests", days],
    queryFn: () => api<TestReport>(`/admin/analytics/tests?days=${days}`),
    enabled: running.length > 0,
  });
  if (!running.length) return null;

  return (
    <Card title="Traffic tests" padded>
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        Each browser tab gets one of two versions at random and keeps it. Anonymous counts: no cookies, nothing about who. Paid orders are
        not split by version, because an order does not say which version its visit had.
      </p>
      {/* the box keeps the control as wide as its choices: the card lays its content out as a column */}
      <div>
        <SegmentedControl
          label="Days shown"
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
        <p className="ad-muted ad-sm">Couldn't load the traffic tests. Try again in a moment.</p>
      ) : (
        running.map(({ key, title, about, names }) => {
          const result = report.data?.tests.find((t) => t.test === key);
          const began = result?.countingFrom;
          // counting began inside these days: they are fewer than they say
          const beganLate = report.data && began && began > report.data.from ? began : null;
          const columns: Column<VersionRow>[] = [
            { key: "version", header: "Version", width: "minmax(130px, 1fr)", render: (r) => names[r.version] },
            { key: "visits", header: "Visits", width: "90px", align: "right", render: (r) => num(r.visits) },
            { key: "views", header: "Product views", width: "140px", align: "right", render: (r) => step(r, r.productViews) },
            { key: "carts", header: "Added to cart", width: "140px", align: "right", render: (r) => step(r, r.addToCarts) },
            { key: "checkouts", header: "Checkouts opened", width: "140px", align: "right", render: (r) => step(r, r.checkouts) },
          ];
          return (
            <section key={key} className="ad-stack" aria-label={title}>
              <h3 className="ad-h3" style={{ margin: 0 }}>
                {title}
              </h3>
              <p className="ad-muted ad-sm" style={{ margin: 0 }}>
                {about}
                {result && !began && " Nothing counted yet."}
                {beganLate && ` Counted from ${dayWords(beganLate, { year: "numeric", month: "short", day: "numeric" })}.`}
              </p>
              {result && began && tooSmall(result.versions) && (
                <Banner>
                  Too early to compare: wait until each version has at least {num(MIN_VISITS)} visits and {MIN_CARTS} adds to cart. Until
                  then a difference may be chance.
                </Banner>
              )}
              <DataTable
                label={title}
                columns={columns}
                rows={result?.versions ?? []}
                rowKey={(r) => r.version}
                loading={report.isPending}
                empty="This test is not counted by the server yet."
                minWidth={700}
              />
            </section>
          );
        })
      )}
    </Card>
  );
}
