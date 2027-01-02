import { useLocation } from "react-router-dom";
import "./events.scss";
import { Menu } from "../../components/overlays/Menu";
import { DISCORD_URL, INSTAGRAM_URL } from "../links";
import { useDocumentHead } from "../seo";
import { downloadIcs, googleCalendarUrl } from "./calendar";
import type { EventInfo } from "./data";
import { eventCounts, eventDateLabel, eventDateShort, eventPlace, isPastEvent } from "./dates";
import { useEvents } from "./useEvents";

/** The month and the day (or days) of an event, for the date block at the start of its row. */
function dateBlock(e: EventInfo) {
  const [month, ...days] = eventDateShort(e.start, e.end).split(" ");
  return { month, days: days.join(" ") };
}

function EventRow({ e, past }: { e: EventInfo; past?: boolean }) {
  const place = eventPlace(e);
  const d = dateBlock(e);
  const row = (
    <>
      <time className="ev-day" dateTime={e.start} title={eventDateLabel(e.start, e.end)}>
        <span className="ev-day__m">{d.month}</span>
        <span className="ev-day__d">{d.days}</span>
      </time>
      <span className="ev-row__main">
        <span className="ev-row__name">{e.name}</span>
        {place && <span className="ev-row__place">{place}</span>}
      </span>
    </>
  );
  return (
    <li>
      <div className={`ev-row ${past ? "is-past" : ""}`}>
        {e.link ? (
          <a className="ev-row__link" href={e.link} target="_blank" rel="noopener noreferrer">
            {row}
            <span className="ev-row__go" aria-hidden>
              ↗
            </span>
          </a>
        ) : (
          <div className="ev-row__link">{row}</div>
        )}
        {!past && (
          // beside the link, not in it: a button can't sit inside a link
          <div className="ev-row__cal">
            <Menu
              label={`Add ${e.name} to your calendar`}
              trigger="Add to calendar ▾"
              items={[
                { label: "Download (.ics)", onSelect: () => downloadIcs(e) },
                { label: "Google Calendar", onSelect: () => window.open(googleCalendarUrl(e), "_blank", "noopener,noreferrer") },
              ]}
            />
          </div>
        )}
      </div>
    </li>
  );
}

/** eventCounts for a list that may hold events without a city, or with one typed without its province: neither counts as a place. */
function placeCounts(events: EventInfo[]) {
  return {
    events: events.length,
    cities: eventCounts(events.filter((e) => e.city)).cities,
    provinces: eventCounts(events.filter((e) => e.city.includes(","))).provinces,
  };
}

export default function Events() {
  const { pathname } = useLocation();
  const { events, waiting } = useEvents({ wait: true });

  useDocumentHead({
    title: "Events | Spin Hobby",
    description: "Find Spin Hobby at anime conventions and community events across Canada: dates, venues and links.",
    path: pathname,
  });

  const upcoming = events.filter((e) => !isPastEvent(e));
  const past = events.filter((e) => isPastEvent(e)).reverse(); // most recent first
  const counts = placeCounts(past);
  // with nothing confirmed yet: the first show of the last year that had any, so a shopper knows roughly when the season starts
  const lastYear = past[0]?.start.slice(0, 4);
  const opener = lastYear ? past.filter((e) => e.start.startsWith(lastYear)).at(-1) : undefined;

  return (
    <main className="ev-wrap">
      <header className="ev-hero">
        <p className="ev-eyebrow">Conventions and community events</p>
        <h1>Meet us at the booth</h1>
        <p className="ev-lead">
          We bring the shop to anime conventions and festivals across Western Canada. Come and see everything in person.
        </p>
        {past.length > 0 && (
          // the numbers are counted from the list below, so they are never out of date
          <dl className={`ev-stats ${waiting ? "ev-wait" : ""}`}>
            <div>
              <dt>{counts.events}</dt>
              <dd>events so far</dd>
            </div>
            <div>
              <dt>{counts.cities}</dt>
              <dd>cities</dd>
            </div>
            <div>
              <dt>{counts.provinces}</dt>
              <dd>provinces</dd>
            </div>
          </dl>
        )}
      </header>

      <section className={waiting ? "ev-wait" : undefined} aria-labelledby="ev-upcoming">
        <h2 id="ev-upcoming" className="ev-h2">
          Coming up
        </h2>
        {upcoming.length ? (
          <ul className="ev-list ev-list--next">
            {upcoming.map((e) => (
              <EventRow key={e.name + e.start} e={e} />
            ))}
          </ul>
        ) : (
          <p className="ev-note">
            No upcoming events are confirmed yet. Each date is added here as soon as it is booked, and announced on our{" "}
            <a href={DISCORD_URL} target="_blank" rel="noreferrer">
              Discord
            </a>{" "}
            and{" "}
            <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer">
              Instagram
            </a>
            .
            {opener &&
              ` In ${opener.start.slice(0, 4)} the season opened with ${opener.name} on ${eventDateLabel(opener.start, opener.end)}.`}
          </p>
        )}
      </section>

      {past.length > 0 && (
        <section aria-labelledby="ev-past">
          <h2 id="ev-past" className="ev-h2">
            Where we have been
          </h2>
          <ul className="ev-list">
            {past.map((e) => (
              <EventRow key={e.name + e.start} e={e} past />
            ))}
          </ul>
        </section>
      )}

      <p className="ev-cta">
        Can't make it to an event? <a href="/">Everything we bring is in the shop →</a>
      </p>
    </main>
  );
}
