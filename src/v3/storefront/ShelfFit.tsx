import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  checkFit,
  convertTyped,
  itemSize,
  length,
  parseLength,
  sidewaysTip,
  sizeFromViewer,
  sizeLine,
  summary,
  verdicts,
  type FitResult,
  type Size,
  type Typed,
  type Unit,
} from "./shelfFitMaths";
import "./ShelfFit.scss";

/** The shopper's shelf space, kept in this browser only (one for every product: it is their shelf, not the item's). Never sent. */
const KEY = "spinhobby-shelf-space";

interface Saved {
  unit: Unit;
  h: string;
  w: string;
  d: string;
}
const BLANK: Saved = { unit: "cm", h: "", w: "", d: "" };

function readSaved(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    if (!raw || typeof raw !== "object") return BLANK;
    const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 12) : "");
    return { unit: raw.unit === "in" ? "in" : "cm", h: text(raw.h), w: text(raw.w), d: text(raw.d) };
  } catch {
    return BLANK; // storage blocked or a broken value: start empty
  }
}
function writeSaved(s: Saved) {
  try {
    if (!s.h && !s.w && !s.d && s.unit === "cm") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private window or storage blocked: the numbers just are not kept for next time */
  }
}

/**
 * The 3D view's real size in full and "Will it fit?", for a model whose file is at the item's real size (see shelfFitMaths.ts for the maths
 * and the 3% rule). When the file is not at real size this shows `stated` (the view's usual "Real size: 23 cm tall") and nothing else.
 *
 * Developers: lazily loaded by ModelDialog.tsx once the model has loaded, with the viewer's getDimensions() (metres). The numbers typed
 * stay in this browser (localStorage, `spinhobby-shelf-space`) and are never sent anywhere.
 */
export default function ShelfFit({
  dims,
  heightMm,
  stated,
}: {
  dims: { x: number; y: number; z: number };
  heightMm: number;
  stated: ReactNode;
}) {
  const item = itemSize(sizeFromViewer(dims), heightMm);
  return item ? <Fit item={item} /> : <>{stated}</>;
}

function Fit({ item }: { item: Size }) {
  const id = useId();
  const [saved, setSaved] = useState(readSaved);
  const [open, setOpen] = useState(() => !!(saved.h || saved.w || saved.d));
  const [announce, setAnnounce] = useState("");
  const heightRef = useRef<HTMLInputElement>(null);
  const { unit } = saved;

  useEffect(() => writeSaved(saved), [saved]);

  const typed = { h: parseLength(saved.h, unit), w: parseLength(saved.w, unit), d: parseLength(saved.d, unit) };
  const mm = (t: Typed) => (t.state === "ok" ? t.mm : null);
  const space = { h: mm(typed.h), w: mm(typed.w), d: mm(typed.d) };
  const result: FitResult | null = space.h == null ? null : checkFit(item, { h: space.h, w: space.w, d: space.d });
  const said = result ? summary(result) : "";

  // the verdict is announced politely once typing pauses, not at every key
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => setAnnounce(said), 700);
    return () => window.clearTimeout(t);
  }, [said, open]);

  const setUnit = (to: Unit) =>
    setSaved((s) => ({ unit: to, h: convertTyped(s.h, s.unit, to), w: convertTyped(s.w, s.unit, to), d: convertTyped(s.d, s.unit, to) }));
  const clear = () => {
    setSaved((s) => ({ ...BLANK, unit: s.unit }));
    heightRef.current?.focus();
  };
  const empty = !saved.h && !saved.w && !saved.d;

  const field = (key: "h" | "w" | "d", label: string, hint: string) => {
    const t = typed[key];
    const errId = `${id}-${key}-err`;
    return (
      <div className="sf-fit__field">
        <label htmlFor={`${id}-${key}`}>
          {label} <span className="sf-fit__opt">{hint}</span>
        </label>
        <div className="sf-fit__box">
          <input
            id={`${id}-${key}`}
            ref={key === "h" ? heightRef : undefined}
            className="sh-input"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            spellCheck={false}
            maxLength={12}
            value={saved[key]}
            onChange={(e) => {
              const v = e.target.value;
              setSaved((s) => ({ ...s, [key]: v }));
            }}
            aria-invalid={t.state === "bad" || undefined}
            aria-describedby={t.state === "bad" ? errId : undefined}
          />
          <span className="sf-fit__unit" aria-hidden="true">
            {unit}
          </span>
        </div>
        {t.state === "bad" && (
          <p id={errId} className="sf-fit__err">
            {t.message}
          </p>
        )}
      </div>
    );
  };

  const tip = result ? sidewaysTip(item, result, unit) : null;

  return (
    <>
      <p className="sf-3d__size">Real size: {sizeLine(item, "cm")}</p>
      {unit === "in" && <p className="sf-3d__note">In inches: {sizeLine(item, "in")}</p>}
      <p className="sf-3d__note">From the size the shop set for this item</p>
      <button
        type="button"
        className="sh-btn sh-btn--ghost sf-fit__toggle"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen((o) => !o)}
      >
        Will it fit? Check a space on your shelf
      </button>
      {open && (
        <div id={`${id}-panel`} className="sf-fit" role="group" aria-label="Will it fit?">
          <p className="sf-fit__hint">Type the space you measured. Height is enough to start. Kept in this browser only and never sent.</p>
          <fieldset className="sf-fit__units">
            <legend className="sh-visually-hidden">Units</legend>
            {(["cm", "in"] as const).map((u) => (
              <label key={u} className="sf-fit__unitpick">
                <input type="radio" name={`${id}-unit`} value={u} checked={unit === u} onChange={() => setUnit(u)} />
                <span>{u === "cm" ? "Centimetres" : "Inches"}</span>
              </label>
            ))}
          </fieldset>
          <div className="sf-fit__fields">
            {field("h", `Height (${unit})`, "")}
            {field("w", `Width (${unit})`, "optional")}
            {field("d", `Depth (${unit})`, "optional")}
          </div>
          <button type="button" className="sh-btn sh-btn--ghost sf-fit__clear" onClick={clear} disabled={empty}>
            Clear
          </button>
          {result ? (
            <div className="sf-fit__result">
              <p className="sf-fit__summary">{said}</p>
              <ul className="sf-fit__list">
                {verdicts(result, unit).map((v) => (
                  <li key={v.label}>
                    <b>{v.label}:</b> {v.text}
                  </li>
                ))}
              </ul>
              {tip && <p className="sf-fit__tip">{tip}</p>}
              <FitDrawing item={item} space={{ h: space.h!, w: space.w }} result={result} unit={unit} />
              <p className="sf-3d__note">These answers are about the numbers you typed, so they are only as right as your measurements.</p>
            </div>
          ) : (
            <p className="sf-3d__note">Type the height of the space to check it.</p>
          )}
          <p className="sh-visually-hidden" role="status">
            {announce}
          </p>
        </div>
      )}
    </>
  );
}

/** Most copies drawn side by side; more are said in words. */
const MAX_DRAWN = 12;

/**
 * A front view to scale: the space typed (its sides only when a width was typed), the item standing on the shelf (as many copies as fit
 * side by side), the room above marked with its measure, and any part that sticks out hatched, outlined in dashes and named in words.
 * Coordinates are millimetres with the shelf at y = 0 and up negative. Text is sized to the drawing so it reads at 360 px wide.
 */
function FitDrawing({ item, space, result, unit }: { item: Size; space: { h: number; w: number | null }; result: FitResult; unit: Unit }) {
  const hatchId = `${useId().replace(/[^a-zA-Z0-9_-]/g, "")}-over`;
  const H = space.h;
  const W = space.w;
  const wide = result.width && !result.width.fits; // only possible with a width typed
  const tall = !result.height.fits;
  const copies = result.width?.fits ? Math.min(result.width.count, MAX_DRAWN) : 1;
  const openW = W ?? item.w * 1.6; // with no width typed, the shelf lines are drawn a little wider than the item
  const x0 = W == null ? (openW - item.w) / 2 : 0;
  const itemsRight = x0 + copies * item.w;
  const right = Math.max(openW, itemsRight);
  const top = Math.min(-H, -item.h);
  const fs = Math.max(right, -top) * 0.06; // text size, in the drawing's own units
  const gap = fs * 0.7;
  const labelRoom = fs * 5;
  const vb = { x: -fs, y: top - fs * 1.2, w: right + gap + labelRoom + fs, h: -top + fs * 1.2 + fs * (wide ? 4.2 : 2.8) };
  const dimX = right + gap;
  const lines = (x: number, y: number, a: string, b: string) => (
    <text x={x} y={y} fontSize={fs} className="sf-fit__svgtext">
      <tspan x={x} dy={-fs * 0.15}>
        {a}
      </tspan>
      <tspan x={x} dy={fs * 1.1}>
        {b}
      </tspan>
    </text>
  );
  const shown = W == null ? `${length(H, unit)} tall` : `${length(W, unit)} wide, ${length(H, unit)} tall`;
  const drawnNote =
    result.width?.fits && result.width.count > MAX_DRAWN
      ? ` ${MAX_DRAWN} of the ${result.width.count} that fit side by side are drawn.`
      : "";
  const deepNote =
    result.depth && !result.depth.fits ? ` Depth is not shown from the front: too deep by ${length(result.depth.over, unit, "up")}.` : "";

  return (
    <figure className="sf-fit__figure">
      <svg
        className="sf-fit__svg"
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        role="img"
        aria-label={`Front view to scale: the item in the space you typed, ${shown}. ${summary(result)}`}
      >
        <defs>
          <pattern id={hatchId} patternUnits="userSpaceOnUse" width={fs * 0.6} height={fs * 0.6} patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2={fs * 0.6} className="sf-fit__hatch" strokeWidth={fs * 0.18} />
          </pattern>
        </defs>
        {/* the shelf the item stands on, and the space typed */}
        <rect x={-fs * 0.5} y={0} width={right + fs} height={fs * 0.35} className="sf-fit__board" />
        {W == null ? (
          <line x1={-fs * 0.5} y1={-H} x2={right + fs * 0.5} y2={-H} className="sf-fit__space" vectorEffect="non-scaling-stroke" />
        ) : (
          <rect x={0} y={-H} width={W} height={H} className="sf-fit__space" vectorEffect="non-scaling-stroke" />
        )}
        {Array.from({ length: copies }, (_, i) => (
          <rect
            key={i}
            x={x0 + i * item.w}
            y={-item.h}
            width={item.w}
            height={item.h}
            className="sf-fit__item"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {item.w > fs * 3 && item.h > fs * 1.6 && (
          <text x={x0 + item.w / 2} y={-Math.min(item.h, H) / 2 + fs * 0.35} fontSize={fs} textAnchor="middle" className="sf-fit__svgtext">
            Item
          </text>
        )}
        {tall && (
          <rect
            x={x0}
            y={-item.h}
            width={copies * item.w}
            height={item.h - H}
            fill={`url(#${hatchId})`}
            className="sf-fit__over"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {wide && W != null && (
          <rect
            x={W}
            y={-item.h}
            width={item.w - W}
            height={item.h}
            fill={`url(#${hatchId})`}
            className="sf-fit__over"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {/* the room above (or how far it sticks up), measured beside the drawing */}
        {result.height.fits && result.height.spare > 0 && (
          <>
            <line x1={dimX} y1={-H} x2={dimX} y2={-item.h} className="sf-fit__dim" vectorEffect="non-scaling-stroke" />
            <line x1={dimX - fs * 0.3} y1={-H} x2={dimX + fs * 0.3} y2={-H} className="sf-fit__dim" vectorEffect="non-scaling-stroke" />
            <line
              x1={dimX - fs * 0.3}
              y1={-item.h}
              x2={dimX + fs * 0.3}
              y2={-item.h}
              className="sf-fit__dim"
              vectorEffect="non-scaling-stroke"
            />
            {lines(dimX + fs * 0.5, (-H - item.h) / 2, length(result.height.spare, unit, "down"), "spare")}
          </>
        )}
        {tall && lines(dimX, (-item.h - H) / 2, `${length(result.height.over, unit, "up")}`, "too tall")}
        {wide && result.width && (
          <text x={W ?? 0} y={fs * 3.6} fontSize={fs} className="sf-fit__svgtext">
            Sticks out {length(result.width.over, unit, "up")} at the side
          </text>
        )}
        <text x={0} y={fs * 1.7} fontSize={fs * 0.85} className="sf-fit__svgtext sf-fit__svgmuted">
          Space you typed
        </text>
      </svg>
      <figcaption className="sf-3d__note">
        Front view, to scale.{drawnNote}
        {deepNote}
      </figcaption>
    </figure>
  );
}
