import { Link } from "react-router-dom";
import { announcementHref, useLiveAnnouncement } from "./announcement";
import type { Sponsor } from "./layout";
import "./announcementBar.scss";

/** The badge itself: plain text (React escapes it), led by its link when it has one. */
export function SponsorMark({ sponsor }: { sponsor: Sponsor }) {
  const href = announcementHref(sponsor.link);
  if (!href) return <span className="sf-utility__sponsor">{sponsor.text}</span>;
  return "path" in href ? (
    <Link className="sf-utility__sponsor" to={href.path}>
      {sponsor.text}
    </Link>
  ) : (
    <a className="sf-utility__sponsor" href={href.url} rel="noopener">
      {sponsor.text}
    </a>
  );
}

/**
 * The top bar's "Sponsor of ..." badge, only between its dates. Its own component, so the clock it keeps re-draws only the badge.
 */
export function SponsorBadge({ sponsor }: { sponsor: Sponsor | null | undefined }) {
  const live = useLiveAnnouncement(sponsor);
  return live && <SponsorMark sponsor={live} />;
}
