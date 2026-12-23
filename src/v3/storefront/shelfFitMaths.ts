/**
 * "Will it fit?" in a product's 3D view: the maths and the words, with no React in it so it can be checked by reading.
 *
 * Every length here is in millimetres. The rules:
 * - The 3D file is used only when its height is within 3% (PROVISIONAL, see HEIGHT_TOLERANCE) of the real height the shop set (`heightMm`); otherwise the file is not at real
 *   size and nothing is worked out from it (never guess). When it is within 3%, the item is the file's shape at the shop's height (width
 *   and depth scaled by the same tiny factor), so the height said here always matches the size line above it.
 * - A verdict is decided on the exact numbers, never on rounded ones. Room to spare is rounded DOWN to 0.1 of the unit shown; how much
 *   something is too big by is rounded UP to 0.1 (never shows 0.0). So a rounded number never turns "does not fit" into "fits".
 * - Inches are exactly 25.4 mm.
 */

export type Unit = "cm" | "in";
export const MM_PER: Record<Unit, number> = { cm: 10, in: 25.4 };

/** An item's or a space's size, in mm. */
export interface Size {
  w: number;
  h: number;
  d: number;
}

/**
 * How far the 3D file's height may be from the shop's real height before the file is treated as not at real size.
 * PROVISIONAL: not measured on real model files; it rests only on the reasoning that a file made at real size should land well within 3%.
 * Check it against real box, scan and AI files before relying on it.
 */
export const HEIGHT_TOLERANCE = 0.03;

/** The biggest space anyone may type: 10 m (anything larger is a typing slip, and the drawing would be meaningless). */
export const MAX_MM = 10_000;

/** Drops floating-point dust (12.3 cm is 123.00000000000001 mm) so equal lengths compare equal. */
const snap = (mm: number) => Math.round(mm * 1e6) / 1e6;

/** The size model-viewer's getDimensions() gives (metres, y up) in mm, or null when it is not a real, positive size. */
export function sizeFromViewer(dim: { x: number; y: number; z: number } | null | undefined): Size | null {
  if (!dim) return null;
  const s = { w: snap(dim.x * 1000), h: snap(dim.y * 1000), d: snap(dim.z * 1000) };
  return [s.w, s.h, s.d].every((v) => Number.isFinite(v) && v > 0) ? s : null;
}

/**
 * The item's size to use, or null when the file is not at real size (its height more than 3% from the shop's) or either is missing.
 * Within 3%, the shop's height wins and width and depth keep the file's proportions.
 */
export function itemSize(file: Size | null, statedMm: number | null): Size | null {
  if (!file || statedMm == null || !Number.isFinite(statedMm) || statedMm <= 0) return null;
  // snapped on both sides: exactly 3% off must count as within, whatever the floating-point dust says
  if (snap(Math.abs(file.h - statedMm)) > snap(statedMm * HEIGHT_TOLERANCE)) return null;
  const k = statedMm / file.h;
  return { w: snap(file.w * k), h: snap(statedMm), d: snap(file.d * k) };
}

type Rounding = "nearest" | "down" | "up";

/** A length as a number of the unit with exactly one decimal ("16.7"), rounded the way asked. */
export function amount(mm: number, unit: Unit, rounding: Rounding = "nearest"): string {
  // tenths of the unit; the 1e-9 keeps 39.99999999 (float dust) from flooring to 39.9 or 40.00000001 from ceiling to 40.1
  const tenths = (mm / MM_PER[unit]) * 10;
  const n = rounding === "down" ? Math.floor(tenths + 1e-9) : rounding === "up" ? Math.ceil(tenths - 1e-9) : Math.round(tenths);
  return (n / 10).toFixed(1);
}

/** "16.7 cm" / "6.6 in". */
export const length = (mm: number, unit: Unit, rounding: Rounding = "nearest") => `${amount(mm, unit, rounding)} ${unit}`;

/** "16.7 cm wide · 25.0 cm tall · 8.1 cm deep". */
export const sizeLine = (s: Size, unit: Unit) => `${length(s.w, unit)} wide · ${length(s.h, unit)} tall · ${length(s.d, unit)} deep`;

/** What one typed box holds. */
export type Typed = { state: "empty" } | { state: "ok"; mm: number } | { state: "bad"; message: string };

/**
 * One typed measurement. Accepts "30", "30.5", "30,5", ".5" and full-width digits (a Japanese keyboard); refuses text, signs, exponents,
 * zero and anything over 10 m. A trailing unit is allowed when it is the chosen one; "1,000" is refused rather than read as 1.
 */
export function parseLength(text: string, unit: Unit): Typed {
  let t = text.normalize("NFKC").trim().toLowerCase();
  if (!t) return { state: "empty" };
  // a unit typed after the number: the chosen one is fine, the other one is a mix-up worth saying
  // ″ (double prime) is not in the list because NFKC above has already turned it into ′′ (two primes)
  const typedUnit = /\s*(cm|in|inch|inches|"|′′)$/.exec(t);
  if (typedUnit) {
    const said: Unit = typedUnit[1] === "cm" ? "cm" : "in";
    if (said !== unit)
      return {
        state: "bad",
        message: `That is in ${said === "cm" ? "centimetres" : "inches"}: choose ${said === "cm" ? "Centimetres" : "Inches"} above.`,
      };
    t = t.slice(0, typedUnit.index);
  }
  // "1,000" is a thousands comma, not 1.000
  if (/^\d{1,3}(,\d{3})+$/.test(t)) return { state: "bad", message: "Type the number without a comma, like 1000." };
  t = t.replace(",", ".");
  if (/^[-−]/.test(t)) return { state: "bad", message: "Type a number above 0." };
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return { state: "bad", message: "Type a number, like 30 or 30.5." };
  const n = Number(t);
  if (!(n > 0)) return { state: "bad", message: "Type a number above 0." };
  const mm = snap(n * MM_PER[unit]);
  if (!(mm > 0)) return { state: "bad", message: "Type a number above 0." };
  if (mm > MAX_MM) return { state: "bad", message: `Type up to ${unit === "cm" ? "1000 cm" : "393.7 in"} (10 m).` };
  return { state: "ok", mm };
}

/**
 * A typed number moved to the other unit when the shopper switches, rounded DOWN to 0.1 (a smaller space is the safe side). A small
 * value that would round down to 0 (refused as a space) keeps just enough decimals to stay above 0, still rounded down: 0.2 cm becomes
 * 0.07 in. Text that is empty or not a number is left as typed.
 */
export function convertTyped(text: string, from: Unit, to: Unit): string {
  const p = parseLength(text, from);
  if (p.state !== "ok" || from === to) return text;
  const s = amount(p.mm, to, "down");
  if (s === "0.0") {
    const n = p.mm / MM_PER[to];
    for (let places = 2; places <= 8; places++) {
      const fine = Math.floor(n * 10 ** places + 1e-9);
      if (fine > 0) return (fine / 10 ** places).toFixed(places);
    }
    return text;
  }
  return s.endsWith(".0") ? s.slice(0, -2) : s;
}

/** How many items fit in a row along `space`, each `item` wide, touching. Exact, without division dust. */
export function sideBySide(space: number, item: number): number {
  if (!(item > 0) || !(space > 0)) return 0;
  let n = Math.floor(space / item);
  while (n > 0 && snap(n * item) > space) n--;
  while (snap((n + 1) * item) <= space) n++;
  return n;
}

export interface AxisFit {
  fits: boolean;
  /** Room left (fits) or how much it is too big by (does not fit), in mm, exact. */
  spare: number;
  over: number;
}

export interface FitResult {
  height: AxisFit;
  /** Present only when a width was typed; `count` is how many fit side by side, `leftover` the width left beside that many (mm). */
  width: (AxisFit & { count: number; leftover: number }) | null;
  depth: AxisFit | null;
  /** Every typed number fits. */
  allFit: boolean;
  /** Width or depth does not fit as it stands, but turned a quarter round (width and depth swapped) both typed ones would. */
  sideways: boolean;
}

const axis = (space: number, item: number): AxisFit =>
  space >= item ? { fits: true, spare: snap(space - item), over: 0 } : { fits: false, spare: 0, over: snap(item - space) };

/** The item against the space typed. Height is required; width and depth are optional (null: not typed). */
export function checkFit(item: Size, space: { h: number; w: number | null; d: number | null }): FitResult {
  const height = axis(space.h, item.h);
  const count = space.w == null ? 0 : sideBySide(space.w, item.w);
  const width = space.w == null ? null : { ...axis(space.w, item.w), count, leftover: snap(space.w - count * item.w) };
  const depth = space.d == null ? null : axis(space.d, item.d);
  const flatFits = (width?.fits ?? true) && (depth?.fits ?? true);
  const turnedFits = (space.w == null || item.d <= space.w) && (space.d == null || item.w <= space.d);
  return {
    height,
    width,
    depth,
    allFit: height.fits && flatFits,
    sideways: (space.w != null || space.d != null) && !flatFits && turnedFits,
  };
}

/** Room to spare in words, rounded down: "4.0 cm", "less than 0.1 cm", or null for none at all. */
export function spareWords(mm: number, unit: Unit): string | null {
  if (mm <= 0) return null;
  const s = amount(mm, unit, "down");
  return s === "0.0" ? `less than 0.1 ${unit}` : `${s} ${unit}`;
}

/** The plain verdict for each typed number, in the order height, width, depth. */
export function verdicts(r: FitResult, unit: Unit): { label: string; text: string; fits: boolean }[] {
  const out: { label: string; text: string; fits: boolean }[] = [];
  const up = (mm: number) => length(mm, unit, "up");
  const h = spareWords(r.height.spare, unit);
  out.push({
    label: "Height",
    fits: r.height.fits,
    text: r.height.fits ? (h ? `Fits: ${h} to spare above` : "Fits exactly: no room to spare above") : `Too tall by ${up(r.height.over)}`,
  });
  if (r.width) {
    const w = spareWords(r.width.spare, unit);
    let text: string;
    if (!r.width.fits) text = `Too wide by ${up(r.width.over)}`;
    else if (r.width.count >= 2) {
      const left = spareWords(r.width.leftover, unit);
      text = `Fits side by side: ${r.width.count}${left ? ` (${left} left over)` : ""}`;
    } else text = w ? `Fits: ${w} to spare at the sides` : "Fits exactly: no room to spare at the sides";
    out.push({ label: "Width", fits: r.width.fits, text });
  }
  if (r.depth) {
    const d = spareWords(r.depth.spare, unit);
    out.push({
      label: "Depth",
      fits: r.depth.fits,
      text: r.depth.fits ? (d ? `Fits: ${d} to spare` : "Fits exactly: no room to spare") : `Too deep by ${up(r.depth.over)}`,
    });
  }
  return out;
}

/** One sentence for the whole check, also what a screen reader hears when it changes. */
export function summary(r: FitResult): string {
  if (r.allFit) return "It fits the numbers you typed.";
  const why = [!r.height.fits && "too tall", r.width && !r.width.fits && "too wide", r.depth && !r.depth.fits && "too deep"].filter(
    Boolean,
  );
  const list = why.length > 1 ? `${why.slice(0, -1).join(", ")} and ${why[why.length - 1]}` : why[0];
  return `It does not fit the numbers you typed: ${list}.`;
}

/** The fact when it only fits turned sideways, or null. */
export function sidewaysTip(item: Size, r: FitResult, unit: Unit): string | null {
  if (!r.sideways) return null;
  const typed = r.width && r.depth ? "the width and depth you typed" : r.width ? "the width you typed" : "the depth you typed";
  return `Turned sideways (width and depth swapped) it is ${length(item.d, unit)} wide and ${length(item.w, unit)} deep, which is within ${typed}.${r.height.fits ? "" : " It is still too tall."}`;
}
