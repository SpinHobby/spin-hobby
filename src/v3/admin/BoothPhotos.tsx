import { Fragment, useCallback, useEffect, useState } from "react";
import { Card } from "../../components";
import { api } from "../../lib/api";
import { isOn } from "../../features";
import { useEvents } from "../events/useEvents";
import { photo } from "../photo";
import { PhotoUploader } from "./Merch";

/** The most booth photos the shop can keep (the server refuses more). */
const MAX_PHOTOS = 24;

interface AdminBoothPhoto {
  id: string;
  imageUrl: string;
  caption: string | null;
  eventName: string | null;
  isVisible: boolean;
  sortOrder: number;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Where the photos show, each where its flag is on. */
const PLACES = [
  isOn("eventsBand") && "in the events band on the home page",
  isOn("soldBoothPhotos") && (
    <>
      on the{" "}
      <a className="ad-link" href="/sold" target="_blank" rel="noopener noreferrer">
        sold pieces page (opens in a new tab)
      </a>
    </>
  ),
  isOn("organizerPage") && (
    <>
      on the{" "}
      <a className="ad-link" href="/organizers" target="_blank" rel="noopener noreferrer">
        page for event organizers (opens in a new tab)
      </a>
    </>
  ),
].filter(Boolean);

/**
 * Admin > Homepage: photos of the shop's table at events. The visible ones show in every one of PLACES.
 * The owner adds one photo at a time, writes what it shows, picks the event, hides it or puts it in a different place in the row.
 */
export function BoothPhotosCard({ flash }: { flash: (m: string) => void }) {
  const [photos, setPhotos] = useState<AdminBoothPhoto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const eventNames = [...new Set(useEvents().events.map((e) => e.name))];

  const load = useCallback(async () => {
    try {
      const res = await api<{ photos: AdminBoothPhoto[] }>("/admin/booth-photos");
      setPhotos(res.photos);
    } catch (e) {
      setPhotos([]);
      // a server without booth photos yet: one plain line in the card, not an error on every visit
      if ((e as { status?: number }).status === 404) setMissing(true);
      else flash(errMsg(e));
    }
  }, [flash]);

  useEffect(() => {
    void load();
  }, [load]);

  const list = photos ?? [];
  const full = list.length >= MAX_PHOTOS;

  const add = async (urls: string[]) => {
    const imageUrl = urls[0];
    if (!imageUrl) return;
    setBusy(true);
    try {
      const res = await api<{ photo: AdminBoothPhoto }>("/admin/booth-photos", { method: "POST", body: JSON.stringify({ imageUrl }) });
      setPhotos((p) => [...(p ?? []), res.photo]);
      flash("Photo added");
    } catch (e) {
      flash(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async (p: AdminBoothPhoto, patch: Partial<Pick<AdminBoothPhoto, "caption" | "eventName" | "isVisible" | "sortOrder">>) => {
    try {
      const res = await api<{ photo: AdminBoothPhoto }>(`/admin/booth-photos/${p.id}`, { method: "PUT", body: JSON.stringify(patch) });
      setPhotos((all) => (all ?? []).map((x) => (x.id === p.id ? res.photo : x)));
      if (patch.isVisible !== undefined) flash(patch.isVisible ? "Shown on the page" : "Hidden from the page");
      else if (patch.caption !== undefined || patch.eventName !== undefined) flash("Saved");
      return true;
    } catch (e) {
      flash(errMsg(e));
      return false;
    }
  };

  const move = async (index: number, by: -1 | 1) => {
    const a = list[index];
    const b = list[index + by];
    if (!a || !b) return;
    // swap the two places; if the two share a number, spread them so the order really changes
    const first = by < 0 ? b : a;
    const second = by < 0 ? a : b;
    const base = Math.min(a.sortOrder, b.sortOrder);
    setBusy(true);
    const ok1 = await save(second, { sortOrder: base });
    const ok2 = await save(first, { sortOrder: base + 1 });
    setBusy(false);
    if (!ok1 || !ok2) await load();
    else setPhotos((all) => [...(all ?? [])].sort((x, y) => x.sortOrder - y.sortOrder));
  };

  const remove = async (p: AdminBoothPhoto) => {
    const name = p.caption || p.eventName || "this photo";
    if (!window.confirm(`Delete "${name}"? It disappears from the website.`)) return;
    try {
      await api(`/admin/booth-photos/${p.id}`, { method: "DELETE" });
      setPhotos((all) => (all ?? []).filter((x) => x.id !== p.id));
      flash("Photo deleted");
    } catch (e) {
      flash(errMsg(e));
    }
  };

  if (missing)
    return (
      <Card title="Booth photos">
        <div className="ad-muted ad-sm" style={{ padding: "10px 18px 14px" }}>
          Booth photos are not available on this server yet.
        </div>
      </Card>
    );

  return (
    <Card title="Booth photos">
      <div className="ad-muted ad-sm" style={{ padding: "10px 18px" }}>
        Photos of your table at events. They show{" "}
        {PLACES.map((place, i) => (
          <Fragment key={i}>
            {i > 0 && (i === PLACES.length - 1 ? " and " : ", ")}
            {place}
          </Fragment>
        ))}
        .
      </div>
      <div style={{ padding: "0 18px 10px" }}>
        {full ? (
          <div className="ad-muted ad-sm">You have {MAX_PHOTOS} photos. That is the most the page can show. Delete one to add another.</div>
        ) : busy ? (
          <div className="ad-muted ad-sm">Working...</div>
        ) : (
          <PhotoUploader urls={[]} onChange={(urls) => void add(urls)} folder="slides" single />
        )}
      </div>
      <div className="ad-muted ad-sm" style={{ padding: "0 18px 6px" }} aria-live="polite">
        {list.length} of {MAX_PHOTOS}
      </div>
      <datalist id="booth-photo-events">
        {eventNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {photos && list.length === 0 && (
        <div className="ad-muted ad-sm" style={{ padding: "6px 18px 14px" }}>
          No booth photos yet.
        </div>
      )}
      {list.map((p, i) => (
        <BoothPhotoRow
          key={`${p.id}-${p.caption ?? ""}-${p.eventName ?? ""}`}
          p={p}
          busy={busy}
          first={i === 0}
          last={i === list.length - 1}
          onSave={(patch) => save(p, patch)}
          onMove={(by) => void move(i, by)}
          onRemove={() => void remove(p)}
        />
      ))}
    </Card>
  );
}

function BoothPhotoRow({
  p,
  busy,
  first,
  last,
  onSave,
  onMove,
  onRemove,
}: {
  p: AdminBoothPhoto;
  busy: boolean;
  first: boolean;
  last: boolean;
  onSave: (patch: Partial<AdminBoothPhoto>) => Promise<boolean>;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [caption, setCaption] = useState(p.caption ?? "");
  const [eventName, setEventName] = useState(p.eventName ?? "");
  const label = p.caption || p.eventName || "this photo";
  return (
    <div className="ad-event" style={{ display: "flex", alignItems: "flex-start" }}>
      <div className="sh-thumb" style={{ width: 88, height: 66, borderRadius: 9, flex: "none" }}>
        <img
          {...photo(p.imageUrl, 176)}
          alt={p.caption || "Booth photo"}
          loading="lazy"
          style={{ objectFit: "cover", width: "100%", height: "100%", opacity: p.isVisible ? 1 : 0.5 }}
        />
      </div>
      <div style={{ flex: "1 1 220px", minWidth: 0, display: "grid", gap: 6 }}>
        <input
          className="sh-input"
          value={caption}
          maxLength={120}
          placeholder="What the photo shows"
          aria-label={`Caption for ${label}`}
          onChange={(e) => setCaption(e.target.value)}
          onBlur={() => {
            if (caption.trim() !== (p.caption ?? ""))
              void onSave({ caption: caption.trim() }).then((ok) => !ok && setCaption(p.caption ?? ""));
          }}
        />
        <input
          className="sh-input"
          value={eventName}
          maxLength={80}
          list="booth-photo-events"
          placeholder="Which event"
          aria-label={`Event for ${label}`}
          onChange={(e) => setEventName(e.target.value)}
          onBlur={() => {
            if (eventName.trim() !== (p.eventName ?? ""))
              void onSave({ eventName: eventName.trim() }).then((ok) => !ok && setEventName(p.eventName ?? ""));
          }}
        />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          className="sh-btn sh-btn--ghost ad-btn-sm"
          style={{ minHeight: 44 }}
          onClick={() => void onSave({ isVisible: !p.isVisible })}
        >
          {p.isVisible ? "Shown on the page (tap to hide)" : "Hidden from the page (tap to show)"}
        </button>
        <button
          type="button"
          className="sh-btn sh-btn--ghost ad-btn-sm"
          style={{ minHeight: 44, minWidth: 44 }}
          disabled={first || busy}
          aria-label={`Move ${label} up`}
          onClick={() => onMove(-1)}
        >
          Up
        </button>
        <button
          type="button"
          className="sh-btn sh-btn--ghost ad-btn-sm"
          style={{ minHeight: 44, minWidth: 44 }}
          disabled={last || busy}
          aria-label={`Move ${label} down`}
          onClick={() => onMove(1)}
        >
          Down
        </button>
        <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" style={{ minHeight: 44 }} onClick={onRemove}>
          Delete
        </button>
      </div>
    </div>
  );
}
