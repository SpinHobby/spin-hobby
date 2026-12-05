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
  spareWords,
  summary,
  verdicts,
  type FitResult,
  type Size,
  type Typed,
  type Unit,
} from "./shelfFitMaths";
import type { ProductModel } from "../types";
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
  kind,
  stated,
}: {
  dims: { x: number; y: number; z: number };
  heightMm: number;
  kind: ProductModel["kind"];
  stated: ReactNode;
}) {
  const item = itemSize(sizeFromViewer(dims), heightMm);
  return item ? <Fit item={item} kind={kind} /> : <>{stated}</>;
}

function Fit({ item, kind }: { item: Size; kind: ProductModel["kind"] }) {
  const id = useId();
  const [saved, setSaved] = useState(readSaved);
  // closed at first on every product, so the model keeps its room; what was typed is still there when it opens
  const [open, setOpen] = useState(false);
  const [announce, setAnnounce] = useState("");
  const heightRef = useRef<HTMLInputElement>(null);
  const { unit } = saved;

  useEffect(() => writeSaved(saved), [saved]);

  const typed = { h: parseLength(saved.h, unit), w: parseLength(saved.w, unit), d: parseLength(saved.d, unit) };
  const mm = (t: Typed) => (t.state === "ok" ? t.mm : null);
  const space = { h: mm(typed.h), w: mm(typed.w), d: mm(typed.d) };
  // a box holding something that is not a number blocks the verdict, so it never covers fewer numbers than were typed
  const unreadable = (["h", "w", "d"] as const).filter((k) => typed[k].state === "bad");
  const result: FitResult | null = space.h == null || unreadable.length ? null : checkFit(item, { h: space.h, w: space.w, d: space.d });
  const said = result ? summary(result) : "";

  // the verdict is announced politely once typing pauses, not at every key
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => setAnnounce(said), 700);
    return () => window.clearTimeout(t);
  }, [said, open]);

  // switching units converts what was typed, rounded down; switching straight back restores exactly what was typed, so going back and
  // forth never shrinks the space
  const lastSwitch = useRef<{ before: Saved; after: Saved } | null>(null);
  const setUnit = (to: Unit) => {
    if (to === saved.unit) return;
    const back = lastSwitch.current;
    const same = (x: Saved, y: Saved) => x.unit === y.unit && x.h === y.h && x.w === y.w && x.d === y.d;
    if (back && same(back.after, saved) && back.before.unit === to) {
      lastSwitch.current = null;
      setSaved(back.before);
      return;
    }
    const next = {
      unit: to,
      h: convertTyped(saved.h, saved.unit, to),
      w: convertTyped(saved.w, saved.unit, to),
      d: convertTyped(saved.d, saved.unit, to),
    };
    lastSwitch.current = { before: saved, after: next };
    setSaved(next);
  };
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
      <p className="sf-3d__size">
        {kind === "box" ? "Real size, in its box" : kind === "ai" ? "Approximate size" : "Real size"}: {sizeLine(item, "cm")}
      </p>
      {unit === "in" && <p className="sf-3d__note">In inches: {sizeLine(item, "in")}</p>}
      <p className="sf-3d__note">
        Height from the size the shop set for this item; width and depth from its 3D model at that height.
        {kind === "ai" && " The 3D model was made by AI from photos, so its width and depth are estimates and may be off."}
      </p>
      <button
        type="button"
        className="sh-btn sh-btn--ghost sf-fit__toggle"
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "Hide “Will it fit?”" : "Will it fit? Check a space on your shelf"}
      </button>
      {open && (
        <div id={`${id}-panel`} className="sf-fit" role="group" aria-label="Will it fit?">
          <p className="sf-fit__hint">
            Type the size of the space you measured. Height alone is enough to start. Your numbers stay in this browser and are never sent.
          </p>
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
              <p className="sf-3d__note">
                These answers compare the numbers you typed with the size above, so they are only as right as your measurements.
              </p>
            </div>
          ) : (
            <p className="sf-3d__note">
              {unreadable.length
                ? `Fix the ${unreadable.map((k) => ({ h: "height", w: "width", d: "depth" })[k]).join(" and ")} above to check it.`
                : "Type the height of the space to check it."}
            </p>
          )}
          <p className="sh-visually-hidden" role="status">
            {announce}
          </p>
        </div>
      )}
    </>
  );
}

/**
 * A front view to scale: the space typed (its sides only when a width was typed), the item standing on the shelf, the room above marked with its measure, and any part that sticks out hatched, outlined in dashes and named in words.
 * Coordinates are millimetres with the shelf at y = 0 and up negative. Text is sized to the drawing so it reads at 360 px wide.
 */
function FitDrawing({ item, space, result, unit }: { item: Size; space: { h: number; w: number | null }; result: FitResult; unit: Unit }) {
  const hatchId = `${useId().replace(/[^a-zA-Z0-9_-]/g, "")}-over`;
  const H = space.h;
  const W = space.w;
  const wide = result.width && !result.width.fits; // only possible with a width typed
  const tall = !result.height.fits;
  const openW = W ?? item.w * 1.6; // with no width typed, the shelf lines are drawn a little wider than the item
  const x0 = W == null ? (openW - item.w) / 2 : 0;
  const itemsRight = x0 + item.w; // one item drawn: how many fit side by side is said in words
  const right = Math.max(openW, itemsRight);
  const top = Math.min(-H, -item.h);
  const fs = Math.max(right, -top) * 0.06; // text size, in the drawing's own units
  const gap = fs * 0.7;
  const labelRoom = fs * 5.5;
  const vb = { x: -fs, y: top - fs * 1.2, w: right + gap + labelRoom + fs, h: -top + fs * 1.2 + fs * 2.8 };
  const spare = spareWords(result.height.spare, unit) ?? "";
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
  const wideNote =
    result.width && !result.width.fits ? ` It sticks out ${length(result.width.over, unit, "up")} at the side (hatched).` : "";
  const tallNote = !result.height.fits ? ` It sticks out ${length(result.height.over, unit, "up")} above (hatched).` : "";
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
        <rect x={x0} y={-item.h} width={item.w} height={item.h} className="sf-fit__item" vectorEffect="non-scaling-stroke" />
        {item.w > fs * 3 && item.h > fs * 1.6 && (
          <text x={x0 + item.w / 2} y={-Math.min(item.h, H) / 2 + fs * 0.35} fontSize={fs} textAnchor="middle" className="sf-fit__svgtext">
            Item
          </text>
        )}
        {tall && (
          <rect
            x={x0}
            y={-item.h}
            width={item.w}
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
            {lines(dimX + fs * 0.5, (-H - item.h) / 2, spare.startsWith("less") ? `< 0.1 ${unit}` : spare, "spare")}
          </>
        )}
        {tall && lines(dimX, (-item.h - H) / 2, `${length(result.height.over, unit, "up")}`, "too tall")}
        {wide && result.width && lines(dimX, -fs * 1.4, length(result.width.over, unit, "up"), "too wide")}
        <text x={0} y={fs * 1.7} fontSize={fs * 0.85} className="sf-fit__svgtext sf-fit__svgmuted">
          Space you typed
        </text>
      </svg>
      <figcaption className="sf-3d__note">
        Front view, to scale.{tallNote}
        {wideNote}
        {deepNote}
      </figcaption>
    </figure>
  );
}
