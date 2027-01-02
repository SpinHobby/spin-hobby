import { Link } from "react-router-dom";
import { ScrollRow } from "../../components/layout/ScrollRow";
import type { EventInfo } from "../events/data";
import { eventDateLabel } from "../events/dates";
import { boothPhotoAlt, useBoothPhotos } from "../organizers/data";
import "./EventsBand.scss";

/**
 * The home page's events block with the flag "eventsBand" on: how many events the shop has been at (`past`, and `when`, from
 * recentPastEvents in events/dates.ts), the next one once the events list has it, and the owner's booth photos (Admin > Homepage).
 * Without photos there is no photo row. homeSections (layout.ts) decides where on the page it goes.
 */
export function EventsBand({ past, when, next }: { past: number; when: string; next?: EventInfo }) {
  const photos = useBoothPhotos();
  return (
    <section id="events" className="sf-panel sf-events" aria-labelledby="events-title">
      <div className="sf-events__head">
        <h2 id="events-title" className="sh-display">
          {past ? `Seen at ${past} convention${past === 1 ? "" : "s"} ${when}` : "Meet us at the con"}
        </h2>
        <Link to="/events" className="sf-events__all">
          See all events →
        </Link>
      </div>
      <p className="sf-meet__text">
        A real shop you can meet in person.
        {!next && " The next dates are announced on Discord and Instagram once they are confirmed."}
      </p>
      {next && (
        <p className="sf-meet__next">
          <span className="sf-meet__tag">Next event</span>
          <b>{next.name}</b>
          <span>{[eventDateLabel(next.start, next.end), next.city].filter(Boolean).join(" · ")}</span>
        </p>
      )}
      {photos.length > 0 && (
        <ScrollRow label="Booth photos" className="sf-meet__photos">
          {photos.map((p) => (
            <img key={p.id} src={p.imageUrl} alt={boothPhotoAlt(p)} loading="lazy" decoding="async" />
          ))}
        </ScrollRow>
      )}
    </section>
  );
}
