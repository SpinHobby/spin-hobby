import { Card, EmptyState } from "../../components";
import { money } from "../format";
import { USAGE_WEEKS, share, signupSummary, usageSummary, type Sales, type Signup, type UsageWeek } from "./tractionText";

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
  return (
    <>
      <p className="ad-strong" style={{ margin: "12px 0 0" }}>
        Sales of Gleamshelf-made products
      </p>
      {a.productsAdded === 0 ? (
        <EmptyState>No product has been added from a Gleamshelf draft yet, so there are no sales to count.</EmptyState>
      ) : (
        <>
          <Line label={`Added, last ${windowDays} days · all time`} value={`${w.productsAdded} · ${a.productsAdded}`} />
          <Line label="Sold online" value={`${w.productsSold} · ${a.productsSold}`} note={`${w.units} · ${a.units} units`} />
          <Line label="Online revenue" value={`${money(w.revenueCents)} · ${money(a.revenueCents)}`} />
          <Line label="Days to first sale, median" value={`${w.medianDaysToFirstSale ?? "–"} · ${a.medianDaysToFirstSale ?? "–"}`} />
          <Line label="Share of online revenue" value={share(sales.revenueInWindow.share)} />
        </>
      )}
      <p className="ad-muted ad-sm" style={{ margin: "6px 0 0" }}>
        Online orders only: in-person Square sales are not included. Paid orders, refunds left out; item prices before discounts, shipping
        and tax. Left of each dot: products added in the last {windowDays} days, with their sales to date; right: all time. The share is of
        every online sale paid in the last {windowDays} days ({money(sales.revenueInWindow.gleamshelfCents)} of{" "}
        {money(sales.revenueInWindow.onlineCents)}).
      </p>
    </>
  );
}

export function UsageCard({ weeks }: { weeks: UsageWeek[] | null }) {
  const u = weeks ? usageSummary(weeks) : null;
  return (
    <Card title={`Gleamshelf usage, last ${USAGE_WEEKS} weeks`} padded>
      {weeks === null ? (
        <p className="ad-muted ad-sm">Loading…</p>
      ) : !weeks.length || !u ? (
        <EmptyState>
          No shop has sent a weekly report yet. Reports start when a shop turns on &ldquo;Share weekly counts with Gleamshelf&rdquo; in the
          app.
        </EmptyState>
      ) : (
        <>
          <Line label="Shops reporting" value={u.shops} />
          <Line label="Listings made" value={u.listings} />
          <Line label="Seconds per listing, median" value={u.medianSeconds ?? "–"} />
          {weeks.slice(0, 4).map((w) => (
            <div key={w.week} className="ad-line">
              <span className="ad-line__main ad-muted ad-sm">Week of {w.week}</span>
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

export function SignupsCard({ signups }: { signups: Signup[] | null }) {
  const s = signups ? signupSummary(signups) : null;
  return (
    <Card title="Gleamshelf sign-ups" padded>
      {signups === null || !s ? (
        <p className="ad-muted ad-sm">Loading…</p>
      ) : !s.total ? (
        <EmptyState>No one has signed up on gleamshelf.com yet.</EmptyState>
      ) : (
        <>
          <Line label="In total" value={`${s.total}${s.capped ? "+" : ""}`} />
          <Line label="This week (since Monday)" value={s.thisWeek} />
          {s.byComputer.map((c) => (
            <Line key={c.label} label={c.label} value={c.n} />
          ))}
        </>
      )}
    </Card>
  );
}
