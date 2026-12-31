import { Suspense, lazy, useState } from "react";
import { loadPhotoEditor } from "./photoEditorChunk";
import type { GleamResult } from "@gleamshelf/react";
import { api, apiBlob } from "../../lib/api";
import { adminPhoto } from "../photo";
import { BackgroundPreview } from "./Backgrounds";
import { preparedFromBlob } from "./image";
import { EditorBoundary } from "./EditorBoundary";
import { PhotoViewer } from "./PhotoViewer";
import type { Background } from "./photoBackgrounds";
import { madeSmallerNote } from "./photoSize";
import type { PhotoSide } from "../types";
import type { OfferedPhoto, PhotoKey, PhotoPick } from "./photoPicks";

const PhotoEditor = lazy(loadPhotoEditor);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Twice the 96 px a photo is shown at (.ad-draftphotos__pic). */
const PHOTO_WIDTH = 192;

const LABELS: Record<"clean" | "studio" | "background" | "cropped" | "original" | "official", { title: string; hint: string }> = {
  clean: {
    title: "Clean product photo",
    hint: "the figure alone, no box print or stickers: drawn by AI from your photo, so check the face, colours and small parts against the real one",
  },
  studio: { title: "Cleaned photo", hint: "made by the photo computer: background removed, stickers off, sharpened" },
  background: {
    title: "Transparent cut-out",
    hint: "just the product, shown on your shop background, which you can change for every product at once",
  },
  cropped: { title: "Cropped", hint: "your photo cropped to the product, nothing else changed (no AI)" },
  original: { title: "As taken", hint: "your photo exactly as it was uploaded" },
  official: { title: "Official photo", hint: "" },
};
/**
 * Where Gleamshelf says the clean photo came from: drawn by its model, the maker's own photo, a shop's copy of it, your own photo of the
 * box, or a base photo someone added on the draft. The same values from a manual push and from the photo computer's listing jobs.
 */
export type CleanFrom = "redraw" | "maker" | "shop" | "own" | "base";
/** The clean photo when the product in it is not drawn: it must not be called AI-drawn (what was touched up is said in each hint). */
const REAL_CLEAN: Record<Exclude<CleanFrom, "redraw">, { title: string; hint: string }> = {
  maker: {
    title: "Maker's photo",
    hint: "the maker's own photo of the figure out of its box, cut out onto white: real pixels, nothing drawn by AI. Check it is the same version as yours",
  },
  shop: {
    title: "Shop's photo",
    hint: "an established shop's photo of the figure, set on white as published: real pixels, nothing drawn by AI. Check it is the same version as yours",
  },
  own: {
    title: "Your box photo, cleaned",
    hint: "your own photo of the box, the product not redrawn: background off, colours made more vivid, and any price stickers it found painted over by the photo computer (AI fills those spots) and the photo may be enlarged. Check where stickers were",
  },
  base: {
    title: "Base photo, cut out",
    hint: "the base photo added on this draft, cut out onto the studio: real pixels, nothing drawn by AI. Check it shows this exact product",
  },
};
/** The clean photo of a draft that does not say where it came from (drafts from older apps): neither AI nor real is claimed. */
const UNKNOWN_CLEAN = {
  title: "Clean product photo",
  hint: "where this photo came from was not recorded, so it may be drawn by AI or a real photo: check it against the real product before using it",
};
/** The name a photo is shown with; the maker's extra photos are numbered ("Official photo 2"). An unsaid clean source is shown as not known. */
const labelOf = (key: PhotoKey, cleanFrom: CleanFrom | null) => {
  const n = /^official(\d+)$/.exec(key)?.[1];
  if (n) return { title: `Official photo ${n}`, hint: "" };
  if (key === "clean" && !cleanFrom) return UNKNOWN_CLEAN;
  // a source this website does not know yet (a newer Gleamshelf or server): not known, never AI nor real
  if (key === "clean" && cleanFrom && cleanFrom !== "redraw") return REAL_CLEAN[cleanFrom as keyof typeof REAL_CLEAN] ?? UNKNOWN_CLEAN;
  return LABELS[key as keyof typeof LABELS];
};

/**
 * Every photo a draft offers, each with where it goes: the website (and the till, through Square) and eBay (not connected yet: what is picked is kept
 * for when it is). The first photo picked for the website is the main one; any can be made main.
 */
export function DraftPhotos({
  draftId,
  shopSide,
  onEdited,
  offered,
  picks,
  onPicks,
  shopBackground,
  official,
  cleanFrom = null,
  title,
  busy,
}: {
  draftId: string;
  /** The size this product's photos will be kept at in Square (chosen for the draft, or the shop's); null when none is chosen, or the product will only be in our database. */
  shopSide: PhotoSide | null;
  /** The draft after a photo was edited or an edit undone. */
  onEdited: (draft: unknown) => void;
  offered: OfferedPhoto[];
  picks: PhotoPick[];
  onPicks: (next: PhotoPick[]) => void;
  /** The shop background the transparent cut-out is shown on (null: white). */
  shopBackground: Background | null;
  official: { pageUrl: string; site: string } | null;
  /** Where the clean photo came from (Gleamshelf says so from 0.8); null: not said, labelled as not known (neither AI nor real). */
  cleanFrom?: CleanFrom | null;
  title: string;
  busy: boolean;
}) {
  const url = (key: PhotoKey) => offered.find((p) => p.key === key)?.url ?? null;
  const set = (key: PhotoKey, change: Partial<PhotoPick>) => onPicks(picks.map((p) => (p.key === key ? { ...p, ...change } : p)));
  const makeMain = (key: PhotoKey) => {
    const me = picks.find((p) => p.key === key)!;
    onPicks([{ ...me, square: true, website: true }, ...picks.filter((p) => p.key !== key)]);
  };
  // the website shows its own first photo: the main one when it is on the website
  const onlyMainOnWebsite = () => {
    const first = picks.find((p) => p.square && p.website)?.key;
    onPicks(picks.map((p) => (p.square ? { ...p, website: p.key === first } : p)));
  };
  const squareOnly = picks.filter((p) => p.square && !p.website).length;
  const onWebsite = picks.filter((p) => p.square && p.website).length;
  const mainKey = picks.find((p) => p.square)?.key ?? null;
  // the photo shown big: its address, and which draft photo it is (to crop it; the background one is only shown)
  const [zoom, setZoom] = useState<{ url: string; key: PhotoKey } | null>(null);
  const [editing, setEditing] = useState<{ key: PhotoKey; source: string } | null>(null);
  const [working, setWorking] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const isEdited = (key: PhotoKey) => offered.find((p) => p.key === key)?.edited ?? false;

  // the photo goes to the editor through the server (a maker's photo cannot be read by the page directly)
  const openEditor = async (key: PhotoKey) => {
    setWorking("Opening the photo…");
    setError("");
    setNote("");
    try {
      setEditing({ key, source: URL.createObjectURL(await apiBlob(`/admin/imports/${draftId}/photos/${key}/file`)) });
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setWorking("");
    }
  };
  const saveEdit = async (result: GleamResult) => {
    const target = editing;
    setEditing(null);
    if (!target) return;
    URL.revokeObjectURL(target.source);
    setWorking("Saving the edit…");
    try {
      const prepared = await preparedFromBlob(result.blob, result.width, result.height);
      onEdited(
        (
          await api<{ draft: unknown }>(`/admin/imports/${draftId}/photos/${target.key}`, {
            method: "PUT",
            body: JSON.stringify({ data: prepared.dataUrl, contentType: prepared.type }),
          })
        ).draft,
      );
      setNote(madeSmallerNote(prepared));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setWorking("");
    }
  };
  /** A crop made in the viewer, kept as the photo's edit (undo brings back the photo as offered). */
  const saveCrop = async (key: PhotoKey, blob: Blob) => {
    const prepared = await preparedFromBlob(blob, 0, 0);
    onEdited(
      (
        await api<{ draft: unknown }>(`/admin/imports/${draftId}/photos/${key}`, {
          method: "PUT",
          body: JSON.stringify({ data: prepared.dataUrl, contentType: prepared.type }),
        })
      ).draft,
    );
    setNote(madeSmallerNote(prepared));
  };
  const undo = async (key: PhotoKey) => {
    setWorking("Undoing the edit…");
    setError("");
    try {
      onEdited((await api<{ draft: unknown }>(`/admin/imports/${draftId}/photos/${key}/edit`, { method: "DELETE" })).draft);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setWorking("");
    }
  };

  return (
    <div className="ad-draftphotos">
      {picks.map((p) => {
        const label = labelOf(p.key, cleanFrom);
        const src = url(p.key);
        return (
          <div key={p.key} className={`ad-draftphotos__item ${p.square || p.ebay ? "is-picked" : ""}`}>
            <div className="ad-draftphotos__pic">
              {p.key === "background" ? (
                <BackgroundPreview
                  cutoutUrl={src}
                  background={shopBackground}
                  width={PHOTO_WIDTH}
                  alt={`${title}, on the shop background`}
                  onClick={() => src && setZoom({ url: src, key: p.key })}
                />
              ) : src ? (
                <img
                  {...adminPhoto(src, PHOTO_WIDTH)}
                  alt={`${title}: ${label.title}`}
                  loading="lazy"
                  onClick={() => setZoom({ url: src, key: p.key })}
                  title="Click to see it bigger and crop"
                  style={{ cursor: "zoom-in" }}
                />
              ) : null}
              {mainKey === p.key && <span className="ad-photos__cover">Main</span>}
              {isEdited(p.key) && <span className="ad-draftphotos__edited">Edited</span>}
            </div>
            <div className="ad-draftphotos__text">
              <b>{label.title}</b>
              <span className="ad-muted ad-sm">
                {p.key.startsWith("official") && official ? (
                  <>
                    from{" "}
                    <a href={official.pageUrl} target="_blank" rel="noreferrer">
                      {official.site}
                    </a>
                    . It belongs to the maker: use it only if that is OK for your shop.
                  </>
                ) : (
                  label.hint
                )}
                {p.key === "background" && (
                  <>
                    {" "}
                    (now: <b>{shopBackground?.name ?? "white"}</b>)
                  </>
                )}
              </span>
            </div>
            <div className="ad-draftphotos__where">
              <label className="ad-check">
                <input
                  type="checkbox"
                  checked={p.square}
                  disabled={busy}
                  // Square alone does not put it on the website (tick Website for that); off Square, it cannot be on the website either
                  onChange={(e) => set(p.key, e.target.checked ? { square: true } : { square: false, website: false })}
                />{" "}
                Square
              </label>
              <label className="ad-check" title="Untick to keep this photo in Square (the till, eBay later) but not show it on the website">
                <input
                  type="checkbox"
                  checked={p.square && p.website}
                  disabled={busy || !p.square}
                  onChange={(e) => set(p.key, { website: e.target.checked })}
                />{" "}
                Website
              </label>
              <label className="ad-check">
                <input type="checkbox" checked={p.ebay} disabled={busy} onChange={(e) => set(p.key, { ebay: e.target.checked })} /> eBay
              </label>
              {p.square && mainKey !== p.key && (
                <button type="button" className="ad-link" disabled={busy} onClick={() => makeMain(p.key)}>
                  Make main
                </button>
              )}
              {p.key !== "background" && (
                <button type="button" className="ad-link" disabled={busy || !!working} onClick={() => void openEditor(p.key)}>
                  Edit / crop
                </button>
              )}
              {isEdited(p.key) && (
                <button type="button" className="ad-link" disabled={busy || !!working} onClick={() => void undo(p.key)}>
                  Undo edit
                </button>
              )}
            </div>
          </div>
        );
      })}
      {working && (
        <span className="ad-muted ad-sm" role="status">
          {working}
        </span>
      )}
      {note && (
        <span className="ad-muted ad-sm" role="status">
          {note}
        </span>
      )}
      {error && (
        <span className="ad-error" role="alert">
          {error}
        </span>
      )}
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        Click a photo to see it bigger and crop it. Photos ticked for Square are kept on the product in Square; untick Website to keep one
        off the website (for eBay later, say). Photos picked for eBay are kept with the product and used when it is listed there.{" "}
        {onWebsite > 1 && (
          <button type="button" className="ad-link" disabled={busy} onClick={onlyMainOnWebsite}>
            Website: main photo only
          </button>
        )}
        {squareOnly > 0 && (
          <>
            {" "}
            ({onWebsite} on the website, {squareOnly} in Square only)
          </>
        )}
      </p>
      {zoom && (
        <PhotoViewer
          src={zoom.url}
          alt={title}
          load={zoom.key === "background" ? undefined : () => apiBlob(`/admin/imports/${draftId}/photos/${zoom.key}/file`)}
          onSave={zoom.key === "background" ? undefined : (blob) => saveCrop(zoom.key, blob)}
          onClose={() => setZoom(null)}
        />
      )}
      {editing && (
        <EditorBoundary
          onClose={() => {
            URL.revokeObjectURL(editing.source);
            setEditing(null);
          }}
        >
          <Suspense fallback={null}>
            <PhotoEditor
              url={editing.source}
              folder="products"
              shopSide={shopSide}
              onCancel={() => {
                URL.revokeObjectURL(editing.source);
                setEditing(null);
              }}
              onDone={(r) => void saveEdit(r)}
            />
          </Suspense>
        </EditorBoundary>
      )}
    </div>
  );
}
