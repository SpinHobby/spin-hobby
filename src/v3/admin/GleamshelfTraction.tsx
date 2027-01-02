import type { ReactNode } from "react";
import { Banner, Card, EmptyState } from "../../components";
import { money } from "../format";
import { SignupList } from "./GleamshelfSignups";
import { USAGE_WEEKS, share, signupSummary, usageSummary, weekLabel, type Sales, type Signup, type UsageWeek } from "./tractionText";

/**
 * The owner's Gleamshelf traction numbers on Admin > Dashboard, beside GleamshelfStats (which loads them): what Gleamshelf-made products
 * sold online, the weekly usage reports shops send, and the gleamshelf.com sign-ups. Owner only: the server sends `sales` to owners alone,
 * and /gleamshelf/updates/usage and /gleamshelf/signups refuse staff. Developers: server src/modules/admin/imports/traction.ts and
 * src/modules/gleamshelf-updates/gleamshelf-usage.service.ts.
 */

function Line({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="ad-line">
      <span className="ad-line__main">{label}</span>
      <span className="ad-strong">{value}</span>
      {note && <span className="ad-muted ad-sm">{note}</span>}
    </div>
  );
}

/** Inside the Gleamshelf card: what the products it made sold online. */
export function SalesLines({ sales, windowDays }: { sales: Sales; windowDays: number }) {
  const w = sales.window;
  const a = sales.allTime;
  const d = (n: number | null) => (n == null ? "–" : `${n} d`);
  return (
    <>
      <p className="ad-strong" style={{ margin: "12px 0 0" }}>
        Sales of Gleamshelf-made products{" "}
        {a.productsAdded > 0 && <span className="ad-muted ad-sm">(last {windowDays} days · all time)</span>}
      </p>
      {a.productsAdded === 0 ? (
        <EmptyState>No product has been added from a Gleamshelf draft yet, so there are no sales to count.</EmptyState>
      ) : (
        <>
          <Line label="Products added" value={`${w.productsAdded} · ${a.productsAdded}`} />
          <Line label="Sold online" value={`${w.productsSold} · ${a.productsSold}`} note={`${w.units} · ${a.units} units`} />
          <Line label="Online revenue" value={`${money(w.revenueCents)} · ${money(a.revenueCents)}`} />
          <Line label="Days to first sale, median" value={`${d(w.medianDaysToFirstSale)} · ${d(a.medianDaysToFirstSale)}`} />
          <Line label={`Share of online revenue, last ${windowDays} days`} value={share(sales.revenueInWindow.share)} />
        </>
      )}
      <p className="ad-muted ad-sm" style={{ margin: "6px 0 0" }}>
        Online orders only: in-person Square sales are not included. Paid orders; orders refunded in full are left out, a part refund is not
        taken off. Item prices before discounts, shipping and tax. Left of each dot: products added in the last {windowDays} days, with
        their sales to date; right: all time. The share is of every online sale paid in the last {windowDays} days (
        {money(sales.revenueInWindow.gleamshelfCents)} of {money(sales.revenueInWindow.onlineCents)}).
      </p>
    </>
  );
}

/** `weeks`: only the last USAGE_WEEKS calendar weeks (recentWeeks). `action`: the copy button, when the main card could not load. */
export function UsageCard({ weeks, action }: { weeks: UsageWeek[] | null; action?: ReactNode }) {
  const u = weeks ? usageSummary(weeks) : null;
  return (
    <Card title={`Gleamshelf usage, last ${USAGE_WEEKS} weeks`} padded action={action}>
      {weeks === null ? (
        <p className="ad-muted ad-sm">Loading…</p>
      ) : !weeks.length || !u ? (
        <EmptyState>
          No shop has sent a weekly report in the last {USAGE_WEEKS} weeks. Reports start when a shop turns on &ldquo;Share weekly counts
          with Gleamshelf&rdquo; in the app.
        </EmptyState>
      ) : (
        <>
          <Line label="Shops reporting" value={u.shops} />
          <Line label="Listings made" value={u.listings} />
          <Line label="Seconds per listing, median" value={u.medianSeconds ?? "–"} />
          {weeks.slice(0, 4).map((w) => (
            <div key={w.week} className="ad-line">
              <span className="ad-line__main ad-muted ad-sm">Week of {weekLabel(w.week)}</span>
              <span className="ad-sm">
                {w.shops} {w.shops === 1 ? "shop" : "shops"} · {w.listings} listings
                {w.medianSecondsPerListing != null && ` · ${Math.round(w.medianSecondsPerListing)} s`}
              </span>
            </div>
          ))}
        </>
      )}
    </Card>
  );
}

/** `error`: the last read failed. Said even over an older answer, so a stale list is never taken for today's. */
export function SignupsCard({ signups, error }: { signups: Signup[] | null; error: string | null }) {
  const s = signups ? signupSummary(signups) : null;
  return (
    <Card title="Gleamshelf sign-ups" padded>
      {error && <Banner tone="error">The sign-ups could not be loaded: {error}</Banner>}
      {signups === null || !s ? (
        !error && <p className="ad-muted ad-sm">Loading…</p>
      ) : !s.total ? (
        <EmptyState>No one has signed up on gleamshelf.com yet.</EmptyState>
      ) : (
        <>
          <Line label="In total" value={`${s.total}${s.capped ? "+" : ""}`} />
          <Line label="This week (since Monday)" value={s.thisWeek} />
          {s.byComputer.map((c) => (
            <Line key={c.label} label={c.label} value={c.n} />
          ))}
          {s.heardFrom && (
            <p className="ad-muted ad-sm" style={{ margin: "6px 0 0" }}>
              How they heard about Gleamshelf: {s.heardFrom}
            </p>
          )}
          <SignupList signups={signups} />
        </>
      )}
    </Card>
  );
}
