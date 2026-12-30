import type { ReactNode } from "react";
import { StatusBadge } from "../../components";
import { adTiming } from "../../components/shop/adRules";
import { SHOP_TIME_LABEL, formatShopTime } from "../../shopTime.js";
import type { BarLine } from "../storefront/layout";
import "./announcementFields.scss";

/** A time as the shop's own clock reads it (Calgary), as the bar's end date is told to shoppers wherever they are. */
const when = (iso: string) =>
  `${formatShopTime(iso, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ${SHOP_TIME_LABEL}`;

/** A top-bar line as shoppers will see it (`children`, in the shop's own bar) and whether it is showing. */
export function BarPreview({
  line,
  barOn,
  off,
  ended,
  children,
}: {
  line: BarLine;
  /** Whether the top bar itself is switched on: off, the line cannot show either. */
  barOn: boolean;
  /** What to say while the bar is off, and once the line has ended. */
  off: string;
  ended: string;
  children: ReactNode;
}) {
  const timing = adTiming({ starts_at: line.startsAt, ends_at: line.endsAt });
  return (
    <div className="ad-annc__preview">
      <div className="ad-annc__status">
        <span className="ad-muted ad-sm">Preview</span>
        {!barOn ? (
          <StatusBadge tone="warn">{off}</StatusBadge>
        ) : timing === "live" ? (
          <StatusBadge tone="good">{line.endsAt ? `Showing until ${when(line.endsAt)}` : "Showing now"}</StatusBadge>
        ) : timing === "waiting" ? (
          <StatusBadge tone="info">{`Starts ${when(line.startsAt!)}`}</StatusBadge>
        ) : (
          <StatusBadge tone="neutral">{ended}</StatusBadge>
        )}
      </div>
      {/* the shop's own top bar, so the owner sees the line as shoppers will (a picture only: its link would leave this unsaved form) */}
      <div className="sf-utility ad-annc__bar" inert>
        <div className="sf-utility__inner">{children}</div>
      </div>
    </div>
  );
}
