import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Button, Card, DataTable, SegmentedControl, Tabs, type Column } from "../../components";
import { dayWords, shopDay } from "./shopTime";
import { HOME_BLOCKS, STEPS, daysFor, weekRows, weeksCsv, type DailyNumbers, type WeekRow } from "./weeklyNumbers";

type Weeks = "8" | "26" | "52";
type View = "steps" | "clicks";

const words = (day: string) => dayWords(day, { year: "numeric", month: "short", day: "numeric" });
const count = (n: number | null | undefined) => (n == null ? <span className="ad-muted ad-sm">Not counted</span> : n.toLocaleString("en-CA"));

/**
 * Admin > Dashboard: the shopping steps week by week, and which home page block products were opened from, to compare the shop before and
 * after a change. "Copy as CSV" keeps the weeks in a spreadsheet. The counts are anonymous (src/lib/analytics.ts).
 */
export function WeekByWeek() {
  const [weeks, setWeeks] = useState<Weeks>("8");
  const [picked, setPicked] = useState<View>("steps");
  const [copied, setCopied] = useState<"" | "done" | "failed">("");
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(""), 2500);
    return () => clearTimeout(t);
  }, [copied]);
  const today = shopDay();
  const report = useQuery({
    queryKey: ["admin", "analytics", "weekly", today, weeks],
    queryFn: () => api<DailyNumbers>(`/admin/analytics?days=${daysFor(Number(weeks), today)}`),
  });
  const rows = report.data ? weekRows(report.data, Number(weeks), today) : [];
  // an API that does not send clicks per block yet: the steps alone, as if there were no second view
  const hasClicks = !!report.data?.homeClicks;
  const view = hasClicks ? picked : "steps";
  const shown: readonly { key: string; label: string }[] = view === "steps" ? STEPS : HOME_BLOCKS;

  const choose = (next: Weeks) => {
    setWeeks(next);
    setCopied(""); // "Copied" was about the other weeks
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(weeksCsv(rows));
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };
  const columns: Column<WeekRow>[] = [
    {
      key: "week",
      header: "Week from",
      width: "minmax(112px, 1fr)",
      render: (r) => {
        const began = view === "steps" ? r.stepsBegan : r.clicksBegan;
        return (
          <>
            {words(r.from)}
            {r.unfinished && <div className="ad-muted ad-sm">Unfinished</div>}
            {began && <div className="ad-muted ad-sm">Counted from {words(began)}</div>}
          </>
        );
      },
    },
    ...shown.map(
      ({ key, label }): Column<WeekRow> => ({
        key,
        header: label,
        width: "108px",
        align: "right",
        render: (r) => count((view === "steps" ? r.steps : r.clicks)?.[key]),
      }),
    ),
  ];
  return (
    <Card
      title="Week by week"
      padded
      action={
        <Button variant="ghost" size="sm" onClick={copy} disabled={!report.data} aria-live="polite">
          {copied === "done" ? "Copied" : copied === "failed" ? "Could not copy" : "Copy as CSV"}
        </Button>
      }
    >
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        Monday to Sunday, Calgary time. Anonymous counts: no cookies, nothing about who. Copy the weeks before a change goes live to compare
        them with the weeks after it.
      </p>
      {/* the box keeps the control as wide as its choices: the card lays its content out as a column */}
      <div>
        <SegmentedControl
          label="Weeks shown"
          size="sm"
          value={weeks}
          onChange={choose}
          options={[
            { value: "8", label: "8 weeks" },
            { value: "26", label: "26 weeks" },
            { value: "52", label: "52 weeks" },
          ]}
        />
      </div>
      {hasClicks && (
        <Tabs
          label="Numbers"
          variant="pills"
          value={view}
          onChange={setPicked}
          items={[
            { key: "steps", label: "Shopping steps" },
            { key: "clicks", label: "Home page clicks" },
          ]}
        />
      )}
      {view === "clicks" && (
        <p className="ad-muted ad-sm" style={{ margin: 0 }}>
          How often a product was opened from each block of the home page. A series tile opens a series page instead, and counts as that.
        </p>
      )}
      {report.error ? (
        <p className="ad-muted ad-sm">Couldn't load the weekly numbers. Try again in a moment.</p>
      ) : (
        <DataTable
          label={view === "steps" ? "Shopping steps per week" : "Home page clicks per week"}
          columns={columns}
          rows={rows}
          rowKey={(r) => r.from}
          loading={report.isPending}
          empty="No weeks to show."
          minWidth={view === "steps" ? 760 : 1480}
        />
      )}
    </Card>
  );
}
