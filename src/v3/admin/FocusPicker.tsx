import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button } from "../../components";
import type { PhotoFrame } from "../photo";

/** Keep in step with MAX_PHOTO_ZOOM in spin-hobby-server src/modules/admin/homepage/banner.ts. */
const MAX_ZOOM = 3;
const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 100) / 100;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/**
 * Picks the point of a photo to keep in view, and how close. The whole photo shows on the left: click or drag to move the ring (or use
 * the arrow keys), and set how close with the slider. `preview` draws the photo as the shop will show it. Where the point is kept is
 * up to the caller: a product's photo (PhotoFocusEditor) or a banner ad's own (Screens.tsx).
 */
export function FocusPicker({
  url,
  saved,
  unmarked,
  label,
  help,
  unmarkedNote,
  previewLabel,
  preview,
  saveLabel,
  resetLabel,
  onSave,
  onReset,
  onClose,
}: {
  url: string;
  /** The point saved for this photo; null for none, undefined while it is loading. */
  saved: PhotoFrame | null | undefined;
  /** Where the ring starts on a photo without a saved point: how the shop frames it then. */
  unmarked: PhotoFrame;
  label: string;
  help: string;
  /** Added to `help` while no point is saved. */
  unmarkedNote: string;
  previewLabel: string;
  preview: (focus: PhotoFrame) => ReactNode;
  saveLabel: string;
  resetLabel: string;
  onSave: (focus: PhotoFrame) => Promise<void> | void;
  onReset: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [focus, setFocus] = useState<PhotoFrame>(saved ?? unmarked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dragging = useRef(false);

  useEffect(() => {
    if (saved) setFocus(saved);
  }, [saved]);

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const img = e.currentTarget.querySelector("img");
    if (!img) return;
    const r = img.getBoundingClientRect();
    if (!r.width || !r.height) return;
    setFocus((f) => ({ ...f, x: clamp(((e.clientX - r.left) / r.width) * 100), y: clamp(((e.clientY - r.top) / r.height) * 100) }));
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    const by: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const d = by[e.key];
    if (!d) return;
    e.preventDefault();
    setFocus((f) => ({ ...f, x: clamp(f.x + d[0]), y: clamp(f.y + d[1]) }));
  };
  const run = async (job: () => Promise<void> | void) => {
    setBusy(true);
    setError("");
    try {
      await job();
      onClose();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ad-frame ad-focus" role="group" aria-label={label}>
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        {help} {saved === null && unmarkedNote}
      </p>
      <div className="ad-frame__row">
        <div
          className="ad-focus__whole"
          tabIndex={0}
          aria-label="The whole photo. Click the point to keep in view, or move the ring with the arrow keys"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragging.current = true;
            point(e);
          }}
          onPointerMove={(e) => dragging.current && point(e)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          onKeyDown={key}
        >
          <span className="ad-focus__photo">
            <img src={url} alt="" draggable={false} />
            <i className="ad-focus__ring" style={{ left: `${focus.x}%`, top: `${focus.y}%` }} aria-hidden />
          </span>
        </div>
        <div className="ad-frame__side">
          <span className="ad-label" style={{ margin: 0 }}>
            {previewLabel}
          </span>
          {preview(focus)}
          <label className="ad-frame__zoom">
            <span className="ad-label" style={{ margin: 0 }}>
              How close {focus.zoom.toFixed(2)}×
            </span>
            <input
              type="range"
              min={1}
              max={MAX_ZOOM}
              step={0.05}
              value={focus.zoom}
              onChange={(e) => setFocus((f) => ({ ...f, zoom: Math.round(Number(e.target.value) * 100) / 100 }))}
            />
          </label>
        </div>
      </div>
      {error && (
        <span className="ad-error" role="alert">
          {error}
        </span>
      )}
      <div className="ad-frame__actions">
        <button type="button" className="ad-link" onClick={() => void run(onReset)} disabled={busy || !saved}>
          {resetLabel}
        </button>
        <span style={{ flex: 1 }} />
        <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => void run(() => onSave(focus))} loading={busy}>
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
