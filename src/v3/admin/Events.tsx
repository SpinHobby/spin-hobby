import { useLayoutEffect, useState } from "react";
import { Card, CheckboxField, EmptyState } from "../../components";
import { api } from "../../lib/api";
import type { StoreEvent } from "../types";
import { isSavedEvent } from "./savedEvent";
import type { Ctx } from "./Screens";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** An event as the API takes it. `confirmed` only when it was just ticked or unticked: left out, the shop keeps its mark. */
const eventBody = (e: StoreEvent, confirmed: boolean | undefined) =>
  JSON.stringify({
    name: e.name,
    city: e.city,
    startDate: e.start_date,
    endDate: e.end_date,
    boothInfo: e.booth_info,
    isVisible: e.is_visible,
    sortOrder: e.sort_order,
    isConfirmed: confirmed,
  });

/** A save on its way: what was changed since it left, and whether the row was removed meanwhile. */
interface Saving {
  held: Partial<StoreEvent> | null;
  removed: boolean;
}

/** The saves on their way, and what they need to finish. */
interface Work {
  /** The list with every change so far, also those not drawn yet. */
  latest: StoreEvent[];
  /** Each event added here: its id by its row key, and its row key by its id. */
  ids: Map<string, string>;
  keys: Map<string, string>;
  saving: Map<string, Saving>;
  /** The "Confirmed" mark the shop has, while a change of it is on its way. */
  marks: Map<string, boolean | undefined>;
}
/** Kept with the admin's own data, not with the card: a save goes on when the screen is left, and the card opened next must know of it. */
const works = new WeakMap<Ctx["setData"], Work>();
function workOf({ setData, data }: Ctx): Work {
  let work = works.get(setData);
  if (!work) works.set(setData, (work = { latest: data.events, ids: new Map(), keys: new Map(), saving: new Map(), marks: new Map() }));
  return work;
}

/**
 * Admin > Homepage > Events. Each field saves itself when left. A row has one request at a time, so a new event is made once however
 * fast it is filled in: what is changed meanwhile goes with the next one. A row keeps its key when its event gets its real id, so the
 * field being typed in stays as it is.
 */
export function EventsCard({ ctx }: { ctx: Ctx }) {
  const events = ctx.data.events;
  const work = workOf(ctx);
  const { ids, keys, saving, marks } = work;
  useLayoutEffect(() => {
    work.latest = events;
  }, [work, events]);
  const update = (change: (list: StoreEvent[]) => StoreEvent[]) => {
    work.latest = change(work.latest);
    ctx.setData((d) => ({ ...d, events: change(d.events) }));
  };

  const find = (key: string) => {
    const id = ids.get(key) ?? key;
    return work.latest.find((e) => e.id === id);
  };

  const send = async (key: string, patch: Partial<StoreEvent>) => {
    const event = find(key);
    if (!event) return;
    const job: Saving = { held: null, removed: false };
    saving.set(key, job);
    const body = eventBody(event, patch.is_confirmed);
    let failed: unknown = null;
    try {
      if (isSavedEvent(event)) await api(`/admin/events/${event.id}`, { method: "PUT", body });
      else {
        const res = await api<{ event: StoreEvent }>("/admin/events", { method: "POST", body });
        ids.set(key, res.event.id);
        keys.set(res.event.id, key);
        update((list) => list.map((x) => (x.id === event.id ? { ...res.event, ...job.held } : x)));
      }
      if (patch.is_confirmed !== undefined) marks.set(key, patch.is_confirmed);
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
      ctx.flash(errMsg(failed));
      // the ads tied to the event read its mark, so a refused one goes back to what the shop has
      if (patch.is_confirmed !== undefined && job.held?.is_confirmed === undefined) {
        const mark = marks.get(key);
        update((list) => list.map((x) => (x.id === event.id ? { ...x, is_confirmed: mark } : x)));
      }
    }
    // an event that could not be made waits, as typed, for the next change
    const next = find(key);
    if (job.held && next && isSavedEvent(next)) return send(key, job.held);
    marks.delete(key);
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
    if (patch.is_confirmed !== undefined && !marks.has(key)) marks.set(key, now.is_confirmed);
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
        Tick “Confirmed” once an event is certain: a banner ad tied to it can then show, until the event's last day is over. The events
        shoppers read about (the Events page and “Meet us at the con”) are a separate list in the website's code, which this one does not
        change.
      </div>
    </Card>
  );
}

function EventRow({ e, onSave, onRemove }: { e: StoreEvent; onSave: (patch: Partial<StoreEvent>) => void; onRemove: () => void }) {
  const [name, setName] = useState(e.name);
  const [city, setCity] = useState(e.city ?? "");
  const named = name.trim();
  return (
    <div className="ad-event">
      <input
        className="ad-event__name"
        value={name}
        placeholder="Event name"
        aria-label="Event name"
        onChange={(x) => setName(x.target.value)}
        onBlur={() => named && name !== e.name && onSave({ name: named })}
      />
      <input
        className="ad-event__name ad-event__city"
        value={city}
        placeholder="City"
        aria-label="City"
        onChange={(x) => setCity(x.target.value)}
        onBlur={() => named && city !== (e.city ?? "") && onSave({ name: named, city: city.trim() || null })}
      />
      <input
        className="sh-input ad-event__date"
        type="date"
        aria-label="Start date"
        value={e.start_date ?? ""}
        onChange={(x) => named && onSave({ name: named, start_date: x.target.value || null })}
      />
      <input
        className="sh-input ad-event__date"
        type="date"
        aria-label="End date"
        value={e.end_date ?? ""}
        onChange={(x) => named && onSave({ name: named, end_date: x.target.value || null })}
      />
      <button type="button" className="ad-x" onClick={onRemove} aria-label={`Remove ${e.name}`}>
        ×
      </button>
      {e.is_confirmed !== undefined && (
        <CheckboxField
          label="Confirmed"
          aria-label={`Confirmed: ${e.name}`}
          checked={e.is_confirmed}
          onChange={(x) => named && onSave({ name: named, is_confirmed: x.target.checked })}
        />
      )}
    </div>
  );
}
