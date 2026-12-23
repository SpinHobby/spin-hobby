import { lazy, Suspense, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { prefersReducedMotion, useEscape } from "../../components/hooks";
import type { ProductModel } from "../types";
import type { ModelViewerNode } from "./model-viewer";
import { loadModelViewer } from "./modelViewerChunk";

/** "23 cm" from 230 mm: centimetres with at most one decimal. */
function heightLabel(mm: number) {
  const cm = Math.round(mm) / 10;
  return `${Number.isInteger(cm) ? cm : cm.toFixed(1)} cm`;
}

// "Will it fit?" (the item's full real size, a shelf-space check and a drawing to scale): fetched only once a model with a real size has
// loaded, never in the shop's first download. If its code cannot be fetched (offline, or a release replaced the files while the page was
// open), the view keeps its usual "Real size" line instead of failing
const ShelfFit = lazy(() => import("./ShelfFit").catch(() => ({ default: ({ stated }: { stated: ReactNode }) => <>{stated}</> })));

/** How long a model may load with no progress before the view says it could not load. */
const QUIET_MS = 30_000;

/**
 * model-viewer's exposure, turned down. It is a tone-mapping multiplier on every pixel the viewer draws (default 1, which 4.4.0
 * multiplies by 1.3 while no environment-image or skybox is set and tone mapping is neutral: so this is 0.91 in effect). Where a
 * model's surface comes from photographs (a box's faces, a scan, photos laid over an AI shape), they already hold the light they were
 * taken in, and at the default the viewer showed them lighter than the photos themselves. PROVISIONAL: measured on 2026-12-04 on the
 * first two models made from the admin (photos laid over the shape), in the viewer's own pixels, with no environment-image and the
 * default tone mapping: the average colour was 18 to 26 levels (of 255) above the maker's front photo at 1, and within 3 at 0.7.
 * Re-measure if either changes. Surfaces coloured by AI, box models and scans get the same value without being measured. Not seen on a
 * phone. It also darkens the shelf view in Android Chrome (WebXR draws with this same setting); Scene Viewer and Quick Look are handed
 * the file and ignore it.
 */
const PHOTO_EXPOSURE = 0.7;

const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, model-viewer, [tabindex]:not([tabindex="-1"])';

/**
 * A product's 3D model, full screen (the product page's "3D" button, and Preview in the admin): drag to turn it round, the model's own
 * sentence about what it is always beneath it, and, only when the item's real height is known, that size and "See it on your shelf" (AR at
 * that fixed size, on a floor or a flat surface such as a shelf or a table), and then, once the model has loaded at that size, its full size
 * and "Will it fit?" (ShelfFit.tsx, fetched on demand). Never turns by itself. The viewer's code is fetched when this
 * opens (modelViewerChunk.ts); if it or the model cannot load, a plain line and Try again, and the page around it carries on.
 *
 * Developers: the shop's model files are written in metres at real size, so nothing here rescales them; `heightMm` is only said. Focus
 * moves to Close, Tab stays inside, Escape closes and focus goes back to the button that opened it. It is drawn in the first `.sh` element
 * (the site's root, which holds the colour tokens), above everything else on the page.
 */
export function ModelDialog({ model, name, onClose }: { model: ProductModel; name: string; onClose: () => void }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const viewerRef = useRef<ModelViewerNode>(null);
  const [still] = useState(prefersReducedMotion);
  // the viewer's code, then the model itself; each Try again is a new attempt
  const [code, setCode] = useState<"loading" | "ready" | "failed">("loading");
  const [shown, setShown] = useState<"loading" | "loaded" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [canAR, setCanAR] = useState(false);
  const [arFailed, setArFailed] = useState(false);
  // the loaded model's size from the viewer (metres), for "Will it fit?"
  const [dims, setDims] = useState<{ x: number; y: number; z: number } | null>(null);
  const realSize = model.heightMm != null;

  useEscape(onClose); // when focus has somehow left the view
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      opener?.focus();
    };
  }, []);

  useEffect(() => {
    let current = true;
    setCode("loading");
    loadModelViewer().then(
      () => current && setCode("ready"),
      () => current && setCode("failed"),
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  useEffect(() => {
    const el = viewerRef.current;
    if (code !== "ready" || !el) return;
    const failed = () => setShown("failed");
    // a load that goes quiet never ends by itself (a compressed model whose decoder is not hosted: three's worker dies without an error
    // event), so 30 s with no progress counts as failed; a slow but moving download keeps resetting it
    let done = false;
    let quiet = window.setTimeout(failed, QUIET_MS);
    const progress = () => {
      window.clearTimeout(quiet);
      if (!done) quiet = window.setTimeout(failed, QUIET_MS);
    };
    const loaded = () => {
      done = true;
      window.clearTimeout(quiet);
      setShown("loaded");
      setCanAR(el.canActivateAR);
      try {
        setDims(el.getDimensions());
      } catch {
        setDims(null); // no size from the viewer: the view stays as it was, with only the stated height
      }
    };
    const arStatus = (e: Event) => {
      setCanAR(el.canActivateAR);
      if ((e as CustomEvent<{ status?: string }>).detail?.status === "failed") setArFailed(true);
    };
    el.addEventListener("load", loaded);
    el.addEventListener("error", failed);
    el.addEventListener("progress", progress);
    el.addEventListener("ar-status", arStatus);
    return () => {
      window.clearTimeout(quiet);
      el.removeEventListener("progress", progress);
      el.removeEventListener("load", loaded);
      el.removeEventListener("error", failed);
      el.removeEventListener("ar-status", arStatus);
    };
  }, [code, attempt]);

  const retry = () => {
    setShown("loading");
    setArFailed(false);
    setDims(null);
    setAttempt((n) => n + 1);
    closeRef.current?.focus(); // Try again is about to go: keep focus (and Escape and Tab) inside the view
  };
  // model-viewer keeps a failed load under its address and would fail again at once: a retry adds a #fragment, which makes it a new
  // address to model-viewer but is never sent to the server, so the same file is fetched again
  const src = attempt ? `${model.url}#try-${attempt}` : model.url;

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // Escape closes this view only, not the admin drawer or page it was opened from (their Escape listens on the window)
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const failedNow = code === "failed" || shown === "failed";
  const statedSize = realSize ? <p className="sf-3d__size">Real size: {heightLabel(model.heightMm!)} tall</p> : null;
  // drawn at the top of the site's own root (where the colour tokens are), not inside the sticky photo column, so the page header cannot
  // sit over it
  return createPortal(
    // tabIndex -1: a click on its text keeps focus in the view rather than dropping it to the page, so Escape still closes only this
    <div className="sf-3d" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialogRef} tabIndex={-1} onKeyDown={onKey}>
      <div className="sf-3d__bar">
        <h2 id={titleId} className="sf-3d__name">
          {name} <span className="sf-3d__kind">3D model</span>
        </h2>
        <button ref={closeRef} type="button" className="sf-3d__close" onClick={onClose} aria-label="Close the 3D view">
          ×
        </button>
      </div>
      <div className="sf-3d__stage">
        {code === "ready" && !failedNow && (
          <model-viewer
            key={attempt}
            ref={viewerRef}
            className="sf-3d__viewer"
            src={src}
            alt={`3D model of ${name}`}
            poster={model.posterUrl ?? undefined}
            camera-controls
            // every drag turns the model (the dialog is full screen, so nothing under it needs to scroll)
            touch-action="none"
            // no hand showing how to drag when the device asks for less motion; the model never turns by itself
            interaction-prompt={still ? "none" : "auto"}
            exposure={PHOTO_EXPOSURE}
            ar={realSize}
            ar-modes="webxr scene-viewer quick-look"
            ar-scale="fixed"
            ar-placement="floor"
          >
            {/* model-viewer's own AR button is replaced by "See it on your shelf" below, next to the real size */}
            <span slot="ar-button" hidden />
          </model-viewer>
        )}
        {!failedNow && shown === "loading" && (
          <p className="sf-3d__status" role="status">
            Loading the 3D model…
          </p>
        )}
        {failedNow && (
          <div className="sf-3d__status" role="alert">
            <p>The 3D model could not load.</p>
            <button type="button" className="sh-btn" onClick={retry}>
              Try again
            </button>
          </div>
        )}
      </div>
      <div className="sf-3d__info">
        <p className="sf-3d__label">{model.label}</p>
        {realSize &&
          (shown === "loaded" && dims ? (
            // the full size and "Will it fit?" replace this line only when the file is at real size; otherwise ShelfFit shows it unchanged
            <Suspense fallback={statedSize}>
              <ShelfFit dims={dims} heightMm={model.heightMm!} kind={model.kind} stated={statedSize} />
            </Suspense>
          ) : (
            statedSize
          ))}
        {realSize &&
          shown === "loaded" &&
          (arFailed ? (
            <p className="sf-3d__note">This device could not start the view on your shelf.</p>
          ) : canAR ? (
            <button
              type="button"
              className="sh-btn sf-3d__ar"
              onClick={() => void viewerRef.current?.activateAR().catch(() => setArFailed(true))}
            >
              See it on your shelf
            </button>
          ) : (
            <p className="sf-3d__note">Open this page on a phone to see it on your shelf</p>
          ))}
        <p className="sf-3d__note">Drag to turn it round · pinch or scroll to zoom</p>
      </div>
    </div>,
    document.querySelector(".sh") ?? document.body,
  );
}
