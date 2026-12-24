import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { useEscape } from "../hooks";
import { barcodeFits, DPI, perSheet, renderSheets, sheetPng, SIZES, type LabelSize, type StickerLabel } from "./labelSheet";
import { ptouchFiles, SHEETS_PER_FILE } from "./ptouch";
import type { Ctx } from "./Screens";
import { shopDay } from "./shopTime";
import { SITE_QR } from "./siteQr";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

interface Label {
  id: string;
  name: string;
  series: string | null;
  code: string | null;
  upc: string | null;
  inSquare: boolean;
  stock: number | null;
  /** The selling price in cents (price tags). */
  priceCents?: number | null;
}

/** A price as a tag prints it: "$50" for whole dollars, "$49.99" otherwise. */
const tagPrice = (cents: number | null | undefined) =>
  cents == null ? null : cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;

const HANDLE_KEY = "spinhobby-tag-handle";
const DEFAULT_HANDLE = "@spinhobby";

/** The most stickers of one product when printing one per unit, so a typo in stock can't print a hundred sheets. */
const MAX_COPIES = 50;

/**
 * What goes on one product's sticker. The barcode is the SKU when it fits; a SKU too long for a scannable barcode at
 * this size falls back to the product's barcode number in Square (its POS finds items by that too); otherwise the
 * SKU is printed as text only.
 */
function sticker(l: Label, size: LabelSize, handle = "", redPrice = false, siteQr = false): StickerLabel {
  if (size === "tag") {
    return { ...stickerCode(l, size), price: tagPrice(l.priceCents), handle: handle.trim() || null, redPrice, siteQr };
  }
  return stickerCode(l, size);
}

function stickerCode(l: Label, size: LabelSize): StickerLabel {
  if (l.code && barcodeFits(l.code, size)) return { name: l.name, series: l.series, code: l.code, barcode: l.code };
  if (l.upc && barcodeFits(l.upc, size)) return { name: l.name, series: l.series, code: l.upc, barcode: l.upc };
  return { name: l.name, series: l.series, code: l.code, barcode: null };
}

/**
 * Shelf stickers for the selected products, as sheets for a Cricut "Print Then Cut". Each sticker has the mascot,
 * "Available on spinhobby.com" and the product's SKU as a barcode, which the cashier scans or types in Square's POS.
 */
export function LabelsDialog({ productIds, ctx, onClose }: { productIds: string[]; ctx: Ctx; onClose: () => void }) {
  const [labels, setLabels] = useState<Label[] | null>(null);
  const [assigned, setAssigned] = useState(0);
  const [busy, setBusy] = useState(false);
  const [size, setSize] = useState<LabelSize>("tag");
  const [perUnit, setPerUnit] = useState(false);
  // a social handle printed on price tags, @spinhobby unless cleared; remembered on this computer
  const [handle, setHandle] = useState(() => {
    try {
      return localStorage.getItem(HANDLE_KEY) ?? DEFAULT_HANDLE;
    } catch {
      return DEFAULT_HANDLE;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(HANDLE_KEY, handle);
    } catch {
      /* private window: not remembered */
    }
  }, [handle]);
  // red prices for sale items only (red reads as "discount"); black otherwise
  const [redPrice, setRedPrice] = useState(false);
  // a QR code to the website on price tags, for the booth
  const [siteQr, setSiteQr] = useState(false);
  const [sheets, setSheets] = useState<string[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [drawError, setDrawError] = useState("");
  useEscape(onClose);

  const make = async () => {
    setBusy(true);
    try {
      const res = await api<{ labels: Label[]; assigned: number }>("/admin/products/labels", {
        method: "POST",
        body: JSON.stringify({ ids: productIds }),
      });
      setLabels(res.labels);
      setAssigned(res.assigned);
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const printed = useMemo(
    () =>
      (labels ?? []).flatMap((l) => {
        const copies = perUnit ? Math.min(Math.max(l.stock ?? 1, 1), MAX_COPIES) : 1;
        const one = sticker(l, size, handle, redPrice, siteQr);
        return Array.from({ length: copies }, () => one);
      }),
    [labels, perUnit, size, handle, redPrice, siteQr],
  );

  // Redraw the sheets whenever the labels, size or copies change.
  useEffect(() => {
    if (!printed.length) return;
    let cancelled = false;
    const urls: string[] = [];
    setDrawing(true);
    setDrawError("");
    renderSheets(printed, size)
      .then(async (canvases) => {
        for (const c of canvases) urls.push(URL.createObjectURL(await sheetPng(c)));
        if (!cancelled) setSheets(urls);
      })
      .catch((e) => {
        if (!cancelled) setDrawError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setDrawing(false);
      });
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [printed, size]);

  const download = (url: string, i: number) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = `spinhobby-labels-${shopDay()}-sheet-${i + 1}.png`;
    a.click();
  };
  // price tags as P-touch Editor files (16 tags each): open one, File > Print, "All Sheets"
  const [ptouchBusy, setPtouchBusy] = useState(false);
  // the P-touch files made for these tags, each a link of its own: a browser lets a page start one download by itself, and blocks the
  // rest ("multiple automatic downloads"), so the first downloads at once and each other one is downloaded by its own click
  const [ptouchLinks, setPtouchLinks] = useState<{ name: string; url: string }[] | null>(null);
  // which of them were downloaded: kept apart from the files, so ticking one never lets go of them (see below)
  const [gotPtouch, setGotPtouch] = useState<Set<number>>(new Set());
  useEffect(() => {
    setPtouchLinks(null); // other tags now: the files made before are for the old ones
  }, [sheets]);
  // the files are let go only when other files replace them or the panel closes: letting go while a download is starting breaks it
  useEffect(() => () => ptouchLinks?.forEach((l) => URL.revokeObjectURL(l.url)), [ptouchLinks]);
  const markGot = (i: number) => setGotPtouch((s) => new Set(s).add(i));
  const downloadPtouch = async () => {
    setPtouchBusy(true);
    try {
      const files = await ptouchFiles(
        sheets,
        DPI,
        printed.map((l) => `${l.price ?? ""} ${l.name}`.trim()),
      );
      const day = shopDay();
      const links = files.map((blob, i) => ({
        name: `spinhobby-tags-${day}${files.length > 1 ? `-${i + 1}-of-${files.length}` : ""}.lbx`,
        url: URL.createObjectURL(blob),
      }));
      setPtouchLinks(links);
      setGotPtouch(new Set([0]));
      const a = document.createElement("a");
      a.href = links[0]!.url;
      a.download = links[0]!.name;
      a.click();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setPtouchBusy(false);
    }
  };
  const downloadAll = async () => {
    for (const [i, url] of sheets.entries()) {
      download(url, i);
      await new Promise((r) => setTimeout(r, 400)); // browsers drop downloads fired all at once
    }
  };

  const noCode = (labels ?? []).filter((l) => !l.code);
  const notInSquare = (labels ?? []).filter((l) => l.code && !l.inSquare);
  const tooLong = (labels ?? []).filter((l) => l.code && !sticker(l, size).barcode);
  const capped = perUnit && (labels ?? []).some((l) => (l.stock ?? 0) > MAX_COPIES);

  return (
    <>
      <div className="sh-overlay" onClick={onClose} />
      <aside className="sh-drawer ad-labels-dialog" role="dialog" aria-modal="true" aria-label="Sticker labels">
        <div className="sh-drawer__head">
          <span>Sticker labels</span>
          <button type="button" className="sh-icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="sh-drawer__body ad-labels">
          {!labels ? (
            <>
              <p>
                <b>
                  {productIds.length} product{productIds.length === 1 ? "" : "s"}
                </b>{" "}
                selected. Each sticker shows the mascot, “Available on spinhobby.com” and a barcode with the product’s code.
              </p>
              <p className="ad-muted ad-sm">
                The cashier scans the barcode, or types the code into the search box, in Square to find the exact listing. Square looks
                items up by SKU, so a product without one is given a short shop code (like SH-7K2QX9), saved to its SKU in Square. Products
                that already have a SKU keep it.
              </p>
              <div className="ad-imports__actions">
                <button type="button" className="sh-btn" disabled={busy} onClick={make}>
                  {busy ? "Getting the codes…" : "Make labels"}
                </button>
                <button type="button" className="sh-btn sh-btn--ghost" onClick={onClose}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="ad-labels__big">
                {printed.length} sticker{printed.length === 1 ? "" : "s"} on {Math.max(1, Math.ceil(printed.length / perSheet(size)))} sheet
                {Math.ceil(printed.length / perSheet(size)) === 1 ? "" : "s"}
              </p>
              {assigned > 0 && (
                <p className="ad-muted ad-sm">
                  {assigned} product{assigned === 1 ? " was" : "s were"} given a new shop code, saved in Square.
                </p>
              )}
              {noCode.length > 0 && (
                <details className="ad-photoq__skipped" open>
                  <summary>{noCode.length} without a code (deleted in Square): the sticker has no barcode</summary>
                  <ul>
                    {noCode.map((l) => (
                      <li key={l.id}>{l.name}</li>
                    ))}
                  </ul>
                </details>
              )}
              {tooLong.length > 0 && (
                <details className="ad-photoq__skipped">
                  <summary>
                    {tooLong.length} SKU{tooLong.length === 1 ? " is" : "s are"} too long for a barcode at this size and{" "}
                    {tooLong.length === 1 ? "has" : "have"} no barcode number in Square: the code is printed as text
                    {size === "small" ? " (try Large)" : ""}
                  </summary>
                  <ul>
                    {tooLong.map((l) => (
                      <li key={l.id}>
                        {l.name}: {l.code}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {notInSquare.length > 0 && (
                <details className="ad-photoq__skipped">
                  <summary>
                    {notInSquare.length} only on the website (not in Square): the cashier can’t ring{" "}
                    {notInSquare.length === 1 ? "it" : "them"} up in Square
                  </summary>
                  <ul>
                    {notInSquare.map((l) => (
                      <li key={l.id}>{l.name}</li>
                    ))}
                  </ul>
                </details>
              )}

              <div className="ad-label">Size</div>
              {(Object.keys(SIZES) as LabelSize[]).map((k) => (
                <label key={k} className="ad-check">
                  <input type="radio" name="label-size" checked={size === k} onChange={() => setSize(k)} /> {SIZES[k].name}{" "}
                  <small className="ad-muted">
                    {k === "tag" ? "(one per label, printed straight to the label printer)" : `(${perSheet(k)} per sheet)`}
                  </small>
                </label>
              ))}
              {size === "tag" && (
                <label className="ad-field">
                  <span className="ad-field__top">Social handle on the tag (optional)</span>
                  <input className="sh-input" placeholder="@spinhobby" value={handle} onChange={(e) => setHandle(e.target.value)} />
                </label>
              )}
              {size === "tag" && (
                <label className="ad-check">
                  <input type="checkbox" checked={redPrice} onChange={(e) => setRedPrice(e.target.checked)} /> Price in red{" "}
                  <small className="ad-muted">(for sale items; needs DK-2251 black and red tape and the driver set to 2-colour)</small>
                </label>
              )}
              {size === "tag" && (
                <label className="ad-check">
                  <input type="checkbox" checked={siteQr} onChange={(e) => setSiteQr(e.target.checked)} /> QR code to the website{" "}
                  <small className="ad-muted">(under the price, in place of the mascot)</small>
                </label>
              )}
              {size === "tag" && siteQr && (
                <p className="ad-muted ad-sm">
                  Opens <code>{SITE_QR.url}</code>. Scan one printed tag with a phone before printing the rest.{" "}
                  <a className="ad-link" href={SITE_QR.sign} target="_blank" rel="noreferrer">
                    Booth sign with the same code
                  </a>
                </p>
              )}
              <div className="ad-label">How many</div>
              <label className="ad-check">
                <input type="radio" name="label-copies" checked={!perUnit} onChange={() => setPerUnit(false)} /> One per product
              </label>
              <label className="ad-check">
                <input type="radio" name="label-copies" checked={perUnit} onChange={() => setPerUnit(true)} /> One per unit in stock{" "}
                <small className="ad-muted">(at least one each{capped ? `, at most ${MAX_COPIES}` : ""})</small>
              </label>

              <div className="ad-labels__sheets" aria-busy={drawing}>
                {drawing && !sheets.length && <div className="ad-muted">Drawing the sheets…</div>}
                {drawError && <div className="ad-error">{drawError}</div>}
                {sheets.map((url, i) => (
                  <figure key={url} className="ad-labels__sheet">
                    <img src={url} alt={`Sheet ${i + 1}`} />
                    <figcaption>
                      <button type="button" className="ad-link" onClick={() => download(url, i)}>
                        Download sheet {i + 1}
                      </button>
                    </figcaption>
                  </figure>
                ))}
              </div>
              <div className="ad-imports__actions">
                {size === "tag" && (
                  <button type="button" className="sh-btn" disabled={!sheets.length || drawing} onClick={() => printTags(sheets)}>
                    Print {sheets.length} tag{sheets.length === 1 ? "" : "s"}
                  </button>
                )}
                {size === "tag" && (
                  <button
                    type="button"
                    className="sh-btn sh-btn--ghost"
                    disabled={!sheets.length || drawing || ptouchBusy}
                    onClick={downloadPtouch}
                  >
                    {ptouchBusy
                      ? "Making the file…"
                      : `For P-touch Editor${sheets.length > SHEETS_PER_FILE ? ` (${Math.ceil(sheets.length / SHEETS_PER_FILE)} files)` : ""}`}
                  </button>
                )}
                <button
                  type="button"
                  className={`sh-btn${size === "tag" ? " sh-btn--ghost" : ""}`}
                  disabled={!sheets.length || drawing}
                  onClick={downloadAll}
                >
                  Download {sheets.length > 1 ? `all ${sheets.length} sheets` : "the sheet"}
                </button>
                <button type="button" className="sh-btn sh-btn--ghost" onClick={onClose}>
                  Done
                </button>
              </div>
              {size === "tag" && ptouchLinks && ptouchLinks.length > 1 && (
                <div className="ad-labels__files" role="group" aria-label="P-touch Editor files">
                  <p className="ad-sm">
                    <b>{ptouchLinks.length} P-touch files</b> ({SHEETS_PER_FILE} tags each at most). The first one downloaded; download each
                    of the others here:
                  </p>
                  <div className="ad-imports__actions">
                    {ptouchLinks.map((l, i) => (
                      <a
                        key={l.url}
                        href={l.url}
                        download={l.name}
                        className={`sh-btn ad-btn-sm${gotPtouch.has(i) ? " sh-btn--ghost" : ""}`}
                        onClick={() => markGot(i)}
                      >
                        {gotPtouch.has(i) ? "✓ " : ""}File {i + 1} of {ptouchLinks.length}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {size === "tag" && (
                <details className="ad-labels__howto" open>
                  <summary>Printing them from P-touch Editor</summary>
                  <ol>
                    <li>
                      Press <b>For P-touch Editor</b> and open the downloaded <b>.lbx</b> file: every tag is a sheet in it (
                      {SHEETS_PER_FILE} at most per file; more tags make several files: the first downloads at once, and a button for each
                      of the others appears under the buttons).
                    </li>
                    <li>
                      Load <b>62 mm continuous tape</b> (DK-2205) in the QL-810W. Each tag is cut at about 25 mm, the tag drawn a little
                      smaller to stay clear of the edges the printer can’t reach.
                    </li>
                    <li>
                      <b>File → Print</b>, choose <b>All Sheets</b> under “Sheet To Be Printed”, and press <b>Print</b>.
                    </li>
                  </ol>
                  <p className="ad-muted ad-sm">P-touch Editor prints the tags in black (a red price prints black).</p>
                </details>
              )}
              {size !== "tag" && (
                <details className="ad-labels__howto" open>
                  <summary>Cutting them on the Cricut</summary>
                  <ol>
                    <li>
                      In Cricut Design Space: <b>New project → Upload → Upload image</b>, pick a sheet, choose <b>Complex</b>, press{" "}
                      <b>Continue</b> (the background is already see-through), then choose <b>Print Then Cut image</b> and <b>Upload</b>.
                    </li>
                    <li>
                      Add it to the canvas and set its width to exactly <b>6.75 in</b> (keep the padlock closed, so the height becomes 9.25
                      in). This keeps the barcodes the right size.
                    </li>
                    <li>
                      Press <b>Make it</b>, then <b>Send to printer</b>: load sticker paper, turn <b>Add bleed</b> on and{" "}
                      <b>Use system dialog</b> on, and print at 100% (actual size, no “fit to page”).
                    </li>
                    <li>
                      Put the printed sheet on the mat (top left), pick <b>Sticker Paper</b> as the material and let the Cricut cut around
                      each sticker.
                    </li>
                  </ol>
                  <p className="ad-muted ad-sm">
                    Try one sticker at the till first: scan it in Square and check the right product comes up.
                  </p>
                </details>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  );
}

/**
 * Prints price tags on the Brother QL-810: a page per tag, exactly 62 × 20 mm, so the printer's own driver cuts after each one. In the print
 * dialog choose the QL-810, paper 62 mm × 20 mm (DK-2205 continuous tape), margins none, scale 100%.
 */
function printTags(urls: string[]) {
  const w = window.open("", "_blank");
  if (!w) return;
  const pages = urls.map((u) => `<img src="${u}" alt="">`).join("");
  w.document.write(`<!doctype html><html><head><title>Spin Hobby price tags</title><style>
    @page { size: 62mm 20mm; margin: 0; }
    html, body { margin: 0; padding: 0; }
    img { display: block; width: 62mm; height: 20mm; page-break-after: always; break-after: page; }
    img:last-child { page-break-after: auto; break-after: auto; }
  </style></head><body>${pages}</body></html>`);
  w.document.close();
  // print once every tag has loaded
  const imgs = Array.from(w.document.images);
  void Promise.all(
    imgs.map((i) =>
      i.complete
        ? Promise.resolve()
        : new Promise((r) => {
            i.onload = i.onerror = r;
          }),
    ),
  ).then(() => {
    w.focus();
    w.print();
  });
}
