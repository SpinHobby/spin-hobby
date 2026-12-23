import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { Banner, Button, Card, CardGrid, SegmentedControl } from "../../components";
import { useAuth } from "../hooks";
import { SalesLines, SignupsCard, UsageCard } from "./GleamshelfTraction";
import { SIGNUPS_KEY, USAGE_WEEKS, applicationText, recentWeeks, type Sales, type Signup, type UsageWeek } from "./tractionText";

type Field = "title" | "description" | "series" | "category" | "photos";

interface Stats {
  received: number;
  added: number;
  restocked: number;
  rejected: number;
  waiting: number;
  oldestWaitingDays: number | null;
  reviewed: number;
  unedited: number;
  changes: Record<Field, number>;
  priced: number;
  priceInMarket: number;
  medianHoursToDecide: number | null;
  photos: { finished: number; used: number; failed: number; medianSeconds: number | null };
  weeks: { week: string; received: number; added: number }[];
  /** Owners only: what Gleamshelf-made products sold online. */
  sales?: Sales;
}

/** The windows the card offers, in days (the server takes 1 to 365). */
type Days = "30" | "90" | "365";

const FIELD_NAMES: Record<Field, string> = {
  title: "title",
  description: "description",
  series: "series",
  category: "category",
  photos: "photos",
};
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");
const hours = (h: number | null) =>
  h == null ? "–" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;

/**
 * Admin > Dashboard: how much listing work Gleamshelf takes off the shop in the last 30, 90 or 365 days. Drafts received and decided, the
 * share added exactly as Gleamshelf wrote them, what people change most, prices inside Gleamshelf's market range, the wait from photo to
 * decision, and the photo queue. Developers: GET /admin/imports/stats?days=30 (server src/modules/admin/imports/imports-stats.service.ts);
 * "unedited" is recorded when a draft is added (imports.added log, data.review), so adds from before that are left out of the share.
 * Owners also see the traction numbers (GleamshelfTraction.tsx): sales of Gleamshelf-made products, usage reports and sign-ups, with
 * a button that copies them as dated plain text for the Y Combinator application.
 */
export function GleamshelfStats() {
  const role = useAuth().user?.role;
  const isOwner = role === "owner";
  /** Null until someone chooses: the card then stays, whatever the read answers, so they can choose again. */
  const [chosen, setChosen] = useState<Days | null>(null);
  const days = chosen ?? "30";
  // the role is in the key because the answer depends on it: a saved owner's answer holds sales that staff may not see
  const statsQuery = useQuery({
    queryKey: ["admin", "gleamshelf-stats", role, days],
    queryFn: () => api<Stats>(`/admin/imports/stats?days=${days}`),
  });
  const s = statsQuery.data ?? null;
  const statsError = errorMessage(statsQuery.error);
  const [usage, setUsage] = useState<UsageWeek[] | null>(null);
  const signupsQuery = useQuery({ queryKey: SIGNUPS_KEY, queryFn: () => api<Signup[]>("/gleamshelf/signups"), enabled: isOwner });
  const signups = signupsQuery.data ?? null;
  const [copied, setCopied] = useState<"" | "done" | "failed">("");
  useEffect(() => {
    if (!isOwner) return;
    // a failed read shows as empty rather than an error on the dashboard
    api<UsageWeek[]>(`/gleamshelf/updates/usage?weeks=${USAGE_WEEKS}`)
      .then((weeks) => setUsage(recentWeeks(weeks)))
      .catch(() => setUsage([]));
  }, [isOwner]);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(""), 2500);
    return () => clearTimeout(t);
  }, [copied]);
  // a failed read of the sign-ups leaves their line out of the copied text rather than holding the rest back
  const ownerNumbersRead = usage !== null && !signupsQuery.isPending;
  const choose = (next: Days) => {
    setChosen(next);
    // "Copied" was about the other window's numbers
    setCopied("");
  };
  const copy = () =>
    navigator.clipboard
      .writeText(applicationText({ windowDays: Number(days), sales: s?.sales ?? null, usage, signups }))
      .then(() => setCopied("done"))
      .catch(() => setCopied("failed"));
  const copyButton = (ready: boolean) => (
    <Button variant="ghost" size="sm" onClick={copy} disabled={!ready} aria-live="polite">
      {copied === "done" ? "Copied" : copied === "failed" ? "Could not copy" : "Copy for the application"}
    </Button>
  );
  const ownerCards = (withCopy: boolean) =>
    isOwner && (
      <CardGrid>
        <UsageCard weeks={usage} action={withCopy && copyButton(ownerNumbersRead)} />
        <SignupsCard signups={signups} error={errorMessage(signupsQuery.error)} />
      </CardGrid>
    );
  // an API without the numbers yet: nothing rather than an error on the dashboard; the owner keeps usage, sign-ups and the copy button
  if (statsError && !s && !chosen) return ownerCards(true) || null;

  const decided = s ? s.added + s.restocked + s.rejected : 0;
  const topChanges = s
    ? (Object.entries(s.changes) as [Field, number][])
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
    : [];
  const peak = s ? Math.max(1, ...s.weeks.map((w) => Math.max(w.received, w.added))) : 1;

  return (
    <>
      <Card title={`Gleamshelf, last ${days} days`} padded action={isOwner && copyButton(!!s && ownerNumbersRead)}>
        <p className="ad-muted ad-sm" style={{ margin: "0 0 12px" }}>
          How much listing work the photo app saves. &ldquo;Added unedited&rdquo; means staff added the draft exactly as Gleamshelf wrote it
          (price and stock aside). Only counts are kept, never who did what.
        </p>
        <div style={{ margin: "0 0 12px" }}>
          <SegmentedControl
            label="Gleamshelf window"
            size="sm"
            value={days}
            onChange={choose}
            options={[
              { value: "30", label: "30 days" },
              { value: "90", label: "90 days" },
              { value: "365", label: "365 days" },
            ]}
          />
        </div>
        {statsError && <Banner tone="error">The Gleamshelf numbers could not be loaded: {statsError}</Banner>}
        {s === null ? (
          !statsError && <p className="ad-muted ad-sm">Loading…</p>
        ) : s.received === 0 && decided === 0 && s.photos.finished === 0 ? (
          <p className="ad-muted ad-sm">No Gleamshelf drafts or photos in the last {days} days. The app connects in Admin &gt; Imports.</p>
        ) : (
          <>
            <div className="ad-line">
              <span className="ad-line__main">Drafts received</span>
              <span className="ad-strong">{s.received}</span>
            </div>
            <div className="ad-line">
              <span className="ad-line__main">Added · restocked · rejected</span>
              <span className="ad-strong">
                {s.added} · {s.restocked} · {s.rejected}
              </span>
            </div>
            <div className="ad-line">
              <span className="ad-line__main">Added unedited</span>
              <span className="ad-strong">{pct(s.unedited, s.reviewed)}</span>
              <span className="ad-muted ad-sm">
                {s.unedited} of {s.reviewed}
              </span>
            </div>
            {topChanges.length > 0 && (
              <div className="ad-line">
                <span className="ad-line__main">Changed most</span>
                <span className="ad-muted ad-sm">{topChanges.map(([f, n]) => `${FIELD_NAMES[f]} (${n})`).join(", ")}</span>
              </div>
            )}
            <div className="ad-line">
              <span className="ad-line__main">Price inside Gleamshelf&apos;s market range</span>
              <span className="ad-strong">{pct(s.priceInMarket, s.priced)}</span>
              <span className="ad-muted ad-sm">
                {s.priceInMarket} of {s.priced}
              </span>
            </div>
            <div className="ad-line">
              <span className="ad-line__main">Photo to decision (median)</span>
              <span className="ad-strong">{hours(s.medianHoursToDecide)}</span>
            </div>
            <div className="ad-line">
              <span className="ad-line__main">Waiting in the inbox</span>
              <span className="ad-strong">{s.waiting}</span>
              {s.oldestWaitingDays != null && <span className="ad-muted ad-sm">oldest {s.oldestWaitingDays} d</span>}
            </div>
            <div className="ad-line">
              <span className="ad-line__main">Photo queue: finished · used · failed</span>
              <span className="ad-strong">
                {s.photos.finished} · {s.photos.used} · {s.photos.failed}
              </span>
              {s.photos.medianSeconds != null && <span className="ad-muted ad-sm">{s.photos.medianSeconds} s a photo</span>}
            </div>
            <div
              style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 56, marginTop: 12 }}
              aria-label="Drafts received and added per week"
            >
              {s.weeks.map((w) => (
                <div
                  key={w.week}
                  title={`Week of ${w.week}: ${w.received} received, ${w.added} added`}
                  style={{ flex: 1, display: "flex", alignItems: "flex-end", gap: 2, height: "100%" }}
                >
                  <span
                    style={{ flex: 1, height: `${(w.received / peak) * 100}%`, minHeight: 2, background: "var(--muted)", opacity: 0.4 }}
                  />
                  <span style={{ flex: 1, height: `${(w.added / peak) * 100}%`, minHeight: 2, background: "var(--teal)" }} />
                </div>
              ))}
            </div>
            <p className="ad-muted ad-sm" style={{ margin: "6px 0 0" }}>
              Last 8 weeks: grey received, teal added or restocked.
            </p>
          </>
        )}
        {s?.sales && <SalesLines sales={s.sales} windowDays={Number(days)} />}
      </Card>
      {ownerCards(false)}
    </>
  );
}
