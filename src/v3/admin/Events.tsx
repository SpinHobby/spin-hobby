import { useLayoutEffect, useState } from "react";
import { Card, CheckboxField, EmptyState } from "../../components";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import type { StoreEvent } from "../types";
import { isNewRow, isSavedEvent } from "./savedEvent";
import type { Ctx } from "./Screens";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/**
 * The fields sent only when they were just changed: left out, the shop keeps its own. A refused one goes back to what the shop has: the
 * ads tied to the event read its mark, and a venue or link is then sent again when its field is left (what was typed stays in it).
 */
const SENT_WHEN_CHANGED = ["is_confirmed", "venue", "link"] as const;
type SentWhenChanged = Pick<StoreEvent, (typeof SENT_WHEN_CHANGED)[number]>;
const changedOf = (patch: Partial<StoreEvent>) => SENT_WHEN_CHANGED.filter((field) => patch[field] !== undefined);
const pick = (from: Partial<StoreEvent>, fields: readonly (keyof SentWhenChanged)[]): SentWhenChanged =>
  Object.fromEntries(fields.map((field) => [field, from[field]]));

/** An event as the API takes it, with what was just changed in it. */
const eventBody = (e: StoreEvent, patch: Partial<StoreEvent>) =>
  JSON.stringify({
    name: e.name,
    city: e.city,
    startDate: e.start_date,
    endDate: e.end_date,
    boothInfo: e.booth_info,
    isVisible: e.is_visible,
    sortOrder: e.sort_order,
    isConfirmed: patch.is_confirmed,
    venue: patch.venue,
    link: patch.link,
  });

/** A save on its way: what was changed since it left, and whether the row was removed meanwhile. */
interface Saving {
  held: Partial<StoreEvent> | null;
  removed: boolean;
}

/** What a new event was first sent as when no clear answer came: the shop may have made it all the same. */
interface Unanswered {
  sent: StoreEvent;
  /** The events there were before it was sent. */
  before: Set<string>;
}
/** A refusal has a 4xx status; a lost connection has none, and an error of the server on the way does not say what was done. */
const isUnanswered = (e: unknown) => {
  const status = (e as { status?: number } | null)?.status ?? 0;
  return status < 400 || status >= 500;
};
const TYPED = ["name", "city", "start_date", "end_date"] as const;

/** The saves on their way, and what they need to finish. */
interface Work {
  /** The list with every change so far, also those not drawn yet. */
  latest: StoreEvent[];
  /** Each event added here: its id by its row key, and its row key by its id. */
  ids: Map<string, string>;
  keys: Map<string, string>;
  saving: Map<string, Saving>;
  /** What the shop has of the fields in SENT_WHEN_CHANGED, while a change of them is on its way. */
  kept: Map<string, SentWhenChanged>;
  unanswered: Map<string, Unanswered>;
}
/** Kept with the admin's own data, not with the card: a save goes on when the screen is left, and the card opened next must know of it. */
const works = new WeakMap<Ctx["setData"], Work>();
function workOf({ setData, data }: Ctx): Work {
  let work = works.get(setData);
  if (!work) {
    work = { latest: data.events, ids: new Map(), keys: new Map(), saving: new Map(), kept: new Map(), unanswered: new Map() };
    works.set(setData, work);
  }
  return work;
}

/**
 * Admin > Homepage > Events. Each field saves itself when left. A row has one request at a time, so a new event is made once however
 * fast it is filled in: what is changed meanwhile goes with the next one. A row keeps its key when its event gets its real id, so the
 * field being typed in stays as it is.
 */
export function EventsCard({ ctx }: { ctx: Ctx }) {
  const loaded = ctx.data.events;
  const work = workOf(ctx);
  const { ids, keys, saving, kept, unanswered } = work;
  // the admin's data read again knows nothing of a row added here and not made yet: it stays, with what is typed in it
  const waiting = work.latest.filter((e) => isNewRow(e) && !ids.has(e.id) && !loaded.some((x) => x.id === e.id));
  const events = waiting.length ? [...loaded, ...waiting] : loaded;
  useLayoutEffect(() => {
    work.latest = events;
    if (joinMade()) return;
    if (events !== loaded) ctx.setData((d) => (d.events === loaded ? { ...d, events } : d));
  });
  const update = (change: (list: StoreEvent[]) => StoreEvent[]) => {
    work.latest = change(work.latest);
    ctx.setData((d) => ({ ...d, events: change(d.events) }));
  };

  /** A new row whose save had no answer, and the event the shop made of it all the same: one row again, with what was typed since. */
  const joinMade = () => {
    for (const row of events) {
      const lost = unanswered.get(row.id);
      if (!lost || saving.has(row.id)) continue;
      const made = events.find(
        (x) => isSavedEvent(x) && !lost.before.has(x.id) && !keys.has(x.id) && (x.name === lost.sent.name || x.name === row.name),
      );
      if (!made) continue;
      unanswered.delete(row.id);
      ids.set(row.id, made.id);
      keys.set(made.id, row.id);
      const typed: Partial<StoreEvent> = Object.fromEntries(TYPED.filter((f) => row[f] !== lost.sent[f]).map((f) => [f, row[f]]));
      const joined = events.filter((x) => x !== row).map((x) => (x === made ? { ...made, ...typed } : x));
      work.latest = joined;
      ctx.setData((d) => (d.events === loaded ? { ...d, events: joined } : d));
      if (Object.keys(typed).length) void send(row.id, typed);
      return true;
    }
    return false;
  };

  const find = (key: string) => {
    const id = ids.get(key) ?? key;
    return work.latest.find((e) => e.id === id);
  };

  /** `later`: changes to send after this one. */
  const send = async (key: string, patch: Partial<StoreEvent>, later: Partial<StoreEvent> | null = null): Promise<void> => {
    const event = find(key);
    if (!event) return;
    const job: Saving = { held: later, removed: false };
    saving.set(key, job);
    const body = eventBody(event, patch);
    const before = new Set(work.latest.map((x) => x.id));
    let failed: unknown = null;
    try {
      if (isSavedEvent(event)) await api(`/admin/events/${event.id}`, { method: "PUT", body });
      else {
        const res = await api<{ event: StoreEvent }>("/admin/events", { method: "POST", body });
        unanswered.delete(key);
        ids.set(key, res.event.id);
        keys.set(res.event.id, key);
        const row = { ...res.event, ...job.held };
        update((list) => {
          // the list may have been read again meanwhile: without the row, or with the event just made
          const others = list.filter((x) => x.id !== row.id);
          if (job.removed) return others;
          return others.some((x) => x.id === event.id) ? others.map((x) => (x.id === event.id ? row : x)) : [...others, row];
        });
      }
      kept.set(key, { ...kept.get(key), ...pick(patch, changedOf(patch)) });
    } catch (e) {
      failed = e ?? new Error();
    }
    saving.delete(key);

    if (job.removed) {
      const id = ids.get(key) ?? event.id;
      if (isSavedEvent({ ...event, id })) await drop(id);
      return;
    }
    if (failed) {
      if (!isSavedEvent(event) && isUnanswered(failed)) {
        if (!unanswered.has(key)) unanswered.set(key, { sent: event, before });
        update((list) => [...list]); // the list may have been read again already, with the event in it
      }
      ctx.flash(errMsg(failed));
      const refused = changedOf(patch).filter((field) => job.held?.[field] === undefined);
      if (refused.length) {
        const was = pick(kept.get(key) ?? {}, refused);
        update((list) => list.map((x) => (x.id === event.id ? { ...x, ...was } : x)));
      }
    }
    // an event that could not be made waits, as typed, for the next change
    const next = find(key);
    if (job.held && next && isSavedEvent(next)) {
      // a link can be refused, so it goes by itself: the other changes are saved all the same
      const { link, ...rest } = job.held;
      return link !== undefined && Object.keys(rest).length ? send(key, rest, { link }) : send(key, job.held);
    }
    kept.delete(key);
    if (!failed) ctx.flash("Event saved");
  };

  const save = (key: string, patch: Partial<StoreEvent>) => {
    const now = find(key);
    if (!now) return;
    const next = { ...now, ...patch };
    if (next.start_date && next.end_date && next.end_date < next.start_date) {
      ctx.flash("End date must be after the start date");
      return;
    }
    kept.set(key, { ...pick(now, changedOf(patch)), ...kept.get(key) });
    update((list) => list.map((x) => (x.id === now.id ? { ...x, ...patch } : x)));
    const job = saving.get(key);
    if (job) job.held = { ...job.held, ...patch };
    else void send(key, patch);
  };

  const drop = async (id: string) => {
    try {
      await api(`/admin/events/${id}`, { method: "DELETE" });
      ctx.flash("Event removed");
    } catch (err) {
      ctx.flash(errMsg(err));
      ctx.reload();
    }
  };
  const remove = (key: string) => {
    const event = find(key);
    if (!event) return;
    update((list) => list.filter((x) => x.id !== event.id));
    const job = saving.get(key);
    if (job)
      job.removed = true; // removed once its save has answered
    else if (isSavedEvent(event)) void drop(event.id);
  };

  const add = () => {
    const id = `new-${Date.now()}`;
    update((list) => [
      ...list,
      {
        id,
        name: "",
        city: null,
        start_date: null,
        end_date: null,
        booth_info: null,
        is_visible: true,
        sort_order: list.length,
      },
    ]);
  };

  return (
    <Card
      title="Events"
      action={
        <button type="button" className="ad-link" onClick={add}>
          + Add event
        </button>
      }
    >
      {events.length === 0 && <EmptyState>No events yet.</EmptyState>}
      {events.map((e) => {
        const key = keys.get(e.id) ?? e.id;
        return <EventRow key={key} e={e} onSave={(patch) => save(key, patch)} onRemove={() => remove(key)} />;
      })}
      <div className="ad-muted ad-sm" style={{ padding: "10px 18px" }}>
        {isOn("eventsFromAdmin") ? (
          <>
            Tick “Confirmed” once an event is certain. With a start date, it then shows on the Events page, the home page, About and the
            page for organizers, and a banner ad tied to it can show until its last day is over. Cancelled? Untick it, and it is gone from
            all of them. Write the city with its province (“Calgary, AB”).
          </>
        ) : (
          <>
            Tick “Confirmed” once an event is certain: a banner ad tied to it can then show, until the event's last day is over. The events
            shoppers read about (the Events page and “Meet us at the con”) are a separate list in the website's code, which this one does
            not change.
          </>
        )}
      </div>
    </Card>
  );
}

function EventRow({ e, onSave, onRemove }: { e: StoreEvent; onSave: (patch: Partial<StoreEvent>) => void; onRemove: () => void }) {
  const [name, setName] = useState(e.name);
  const [city, setCity] = useState(e.city ?? "");
  const [venue, setVenue] = useState(e.venue ?? "");
  const [link, setLink] = useState(e.link ?? "");
  const named = name.trim();
  return (
    <div className="ad-event ad-event--fields">
      <label className="ad-event__field">
        <span>Event name</span>
        <input
          className="sh-input"
          value={name}
          maxLength={160}
          onChange={(x) => setName(x.target.value)}
          onBlur={() => named && name !== e.name && onSave({ name: named })}
        />
      </label>
      <label className="ad-event__field">
        <span>City</span>
        <input
          className="sh-input"
          value={city}
          maxLength={120}
          placeholder="Calgary, AB"
          onChange={(x) => setCity(x.target.value)}
          onBlur={() => named && city !== (e.city ?? "") && onSave({ name: named, city: city.trim() || null })}
        />
      </label>
      <label className="ad-event__field">
        <span>Start date</span>
        <input
          className="sh-input"
          type="date"
          value={e.start_date ?? ""}
          onChange={(x) => named && onSave({ name: named, start_date: x.target.value || null })}
        />
      </label>
      <label className="ad-event__field">
        <span>End date</span>
        <input
          className="sh-input"
          type="date"
          value={e.end_date ?? ""}
          onChange={(x) => named && onSave({ name: named, end_date: x.target.value || null })}
        />
      </label>
      <button type="button" className="ad-x" onClick={onRemove} aria-label={`Remove ${e.name}`}>
        ×
      </button>
      {/* like the mark below: only for a saved event, and a shop that keeps them */}
      {e.venue !== undefined && (
        <label className="ad-event__field">
          <span>Venue (optional)</span>
          <input
            className="sh-input"
            value={venue}
            maxLength={160}
            placeholder="Genesis Centre"
            onChange={(x) => setVenue(x.target.value)}
            onBlur={() => named && venue.trim() !== (e.venue ?? "") && onSave({ name: named, venue: venue.trim() || null })}
          />
        </label>
      )}
      {e.link !== undefined && (
        <label className="ad-event__field">
          <span>Website (optional)</span>
          <input
            className="sh-input"
            type="url"
            inputMode="url"
            value={link}
            maxLength={1000}
            placeholder="https://"
            onChange={(x) => setLink(x.target.value)}
            onBlur={() => named && link.trim() !== (e.link ?? "") && onSave({ name: named, link: link.trim() || null })}
          />
        </label>
      )}
      {e.is_confirmed !== undefined && (
        <CheckboxField
          label="Confirmed"
          aria-label={`Confirmed: ${e.name}`}
          checked={e.is_confirmed}
          onChange={(x) => named && onSave({ name: named, is_confirmed: x.target.checked })}
        />
      )}
      {isOn("eventsFromAdmin") && e.is_confirmed && !e.start_date && (
        <div className="ad-muted ad-sm ad-event__hint">Give it a start date: shoppers don't see it without one.</div>
      )}
    </div>
  );
}
