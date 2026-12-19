import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { prefersReducedMotion } from "../../components/hooks";
import { SHOP_TIME_LABEL, formatShopTime } from "../../shopTime.js";
import { announcementHref, timeLeft, useLiveAnnouncement } from "./announcement";
import type { Announcement } from "./layout";
import "./announcementBar.scss";

/** The end as words, for screen readers: "Ends Tuesday, December 22 at 11:59 p.m. Calgary time". Told on the shop's own clock
 *  (src/shopTime.js), with the zone named, so "until Jan 3" in the owner's words never reads as "Ends January 4" to a shopper
 *  further east, whatever time-zone data their browser has. */
const endsLabel = (endsAt: string) =>
  `Ends ${formatShopTime(endsAt, { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })} ${SHOP_TIME_LABEL}`;

/**
 * The time left until `endsAt`. The ticking numbers are hidden from screen readers (they would be read out every second); a
 * hidden sentence with the end date says the same once. Ticks each second, or each minute without seconds for shoppers who ask
 * their device for less motion. Fixed-width digits and a reserved width keep the bar from moving as it counts. Before `startsAt`
 * (only the admin's preview shows a message that early) it stands still at the length of the whole run, as shoppers will first see it;
 * after the end (again only in the preview) it reads "Ended" and stops.
 */
function Countdown({ endsAt, startsAt }: { endsAt: string; startsAt: string | null }) {
  const end = Date.parse(endsAt);
  const start = startsAt ? Date.parse(startsAt) : NaN;
  const [calm] = useState(prefersReducedMotion);
  const [now, setNow] = useState(() => Date.now());
  const ended = now >= end;
  // the widest it will be is its first width (the days only go down): keep that room, measured before the first paint, so the
  // word after it never moves when a day or the hours run out
  const box = useRef<HTMLElement>(null);
  // (measured again once the shop's web font has loaded, as the first measure may be in the fallback font)
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const keep = () => {
      el.style.minWidth = "";
      el.style.minWidth = `${el.getBoundingClientRect().width}px`;
    };
    keep();
    let alive = true;
    document.fonts?.ready.then(() => alive && keep());
    return () => {
      alive = false;
    };
  }, [ended]);
  useEffect(() => {
    // over: nothing left to count
    if (ended) return;
    // not started yet: look again when it starts (or in a minute, the most a timer is trusted to wait)
    if (now < start) {
      const timer = window.setTimeout(() => setNow(Date.now()), Math.min(start - now + 20, 60_000));
      return () => window.clearTimeout(timer);
    }
    const step = calm ? 60_000 : 1000;
    // wake just after the next whole second (or minute) of the time left, so the numbers change evenly
    const wait = ((end - now) % step) + 20;
    const timer = window.setTimeout(() => setNow(Date.now()), wait > 20 ? wait : step);
    return () => window.clearTimeout(timer);
  }, [end, start, now, calm, ended]);
  return (
    <span className="sf-utility__count">
      {ended ? (
        "Ended"
      ) : (
        <>
          <span aria-hidden>
            <b className="sf-utility__left" ref={box}>
              {timeLeft(end - Math.max(now, start || now), !calm)}
            </b>{" "}
            left
          </span>
          <span className="sh-visually-hidden">{endsLabel(endsAt)}</span>
        </>
      )}
    </span>
  );
}

/** The owner's message in the top bar: plain text (React escapes it), its link, and the countdown when asked for. */
export function AnnouncementLine({ announcement: a }: { announcement: Announcement }) {
  const href = announcementHref(a.link);
  const text = (
    <>
      <span className="sf-gold" aria-hidden>
        ●
      </span>{" "}
      {a.text}
    </>
  );
  // the words in one box (sf-utility__msg), so a phone can keep them to one line of a fixed height
  return (
    <span className={`sf-utility__ship sf-utility__ship--news${a.countdown && a.endsAt ? " sf-utility__ship--count" : ""}`}>
      {href && "path" in href ? (
        <Link className="sf-utility__msg" to={href.path}>
          {text}
        </Link>
      ) : href ? (
        <a className="sf-utility__msg" href={href.url} rel="noopener">
          {text}
        </a>
      ) : (
        <span className="sf-utility__msg">{text}</span>
      )}
      {a.countdown && a.endsAt && <Countdown endsAt={a.endsAt} startsAt={a.startsAt} />}
    </span>
  );
}

/**
 * The top bar's message: the owner's announcement while it is live, else what is inside (the free-shipping line). Its own
 * component, so the clock it keeps re-draws only the bar, never the shop around it.
 */
export function AnnouncementSlot({ announcement, children }: { announcement: Announcement | null | undefined; children: ReactNode }) {
  const live = useLiveAnnouncement(announcement);
  return live ? <AnnouncementLine announcement={live} /> : <>{children}</>;
}
