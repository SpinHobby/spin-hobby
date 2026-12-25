import { SelectField } from "../../components";
import type { StoreEvent } from "../types";

/** Ties a banner ad to one event of the Events list, or to none. An event that was deleted stays chosen, so the ad is not let loose. */
export function AdEventField({
  eventId,
  events,
  onSave,
}: {
  eventId: string | null;
  /** The saved events: an ad can't be tied to one the shop does not have yet. */
  events: StoreEvent[];
  onSave: (patch: { event_id: string | null }) => void;
}) {
  const options = events.map((e) => ({ value: e.id, label: [e.name, e.start_date].filter(Boolean).join(" · ") }));
  if (eventId && !events.some((e) => e.id === eventId)) options.unshift({ value: eventId, label: "An event no longer in the list" });
  return (
    <>
      <SelectField
        label="Only for an event"
        placeholder="No event"
        options={options}
        value={eventId ?? ""}
        onChange={(e) => onSave({ event_id: e.target.value || null })}
      />
      <span className="ad-muted ad-sm">
        With an event, the ad also waits until the event is marked Confirmed (Events, on this page), and stops after its last day.
      </span>
    </>
  );
}
