import { useState } from "react";
import { api } from "../../lib/api";
import { adminPhoto } from "../photo";
import { RejectDraft } from "./RejectDraft";
import type { Ctx } from "./Screens";

/** The mark on a draft the photo computer stopped at, because the shop lists the product (spin-hobby-server docs/GLEAMSHELF.md, "Already listed"). */
export interface AlreadyListedMark {
  by: "barcode" | "identity";
  productIds: string[];
}
interface Listed {
  id: string;
  name: string;
  stockCount: number | null;
  imageUrl: string | null;
  hidden: boolean;
}

const HOW: Record<AlreadyListedMark["by"], string> = {
  barcode: "Matched by the barcode in your photo.",
  identity: "Matched by what the box says: the same character, line and version.",
};

/**
 * A photo of a product the shop already lists: the photo as taken beside that listing, to add to its stock in one click. No full draft was made; a
 * person can still ask for one (the match can be wrong), and it replaces this card when the photo computer has made it.
 */
export function AlreadyListedCard({
  draft,
  mark,
  listed,
  ctx,
  onDone,
}: {
  draft: { id: string; title: string; imageUrl: string | null; beingMade?: boolean; waitingJobId?: string | null };
  mark: AlreadyListedMark;
  /** The marked listings the shop still has (more than one when they share a barcode). */
  listed: Listed[];
  ctx: Ctx;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const count = Number(quantity);
  const valid = Number.isInteger(count) && count >= 1;
  const send = async (path: string, body: object, said: (answer: { stockCount?: number }) => string) => {
    setBusy(true);
    try {
      ctx.flash(said(await api(path, { method: "POST", body: JSON.stringify(body) })));
      onDone();
      return true;
    } catch (e) {
      ctx.flash(e instanceof Error ? e.message : "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const restock = async (p: Listed) => {
    const added = await send(
      `/admin/imports/${draft.id}/restock`,
      { productId: p.id, quantity: count },
      (r) => `Added ${count} to ${p.name} (now ${r.stockCount} in stock)`,
    );
    if (added) ctx.reload();
  };
  const makeFull = () =>
    send(
      `/admin/listing-jobs/drafts/${draft.id}`,
      { fullDraft: true },
      () => "Sent to the photo computer: the full draft replaces this one when it is made.",
    );
  const waiting = draft.waitingJobId;
  const cancelFull = () => send(`/admin/listing-jobs/${waiting}/cancel`, {}, () => "Cancelled: the full draft will not be made.");
  const stopped = busy || !!draft.beingMade;
  return (
    <section className="ad-card ad-imports__card" id={`draft-${draft.id}`}>
      <div className="ad-imports__photo">
        {draft.imageUrl ? (
          <a href={draft.imageUrl} target="_blank" rel="noreferrer" title="Open your photo">
            <img className="ad-imports__taken" {...adminPhoto(draft.imageUrl, 640)} alt="Your photo, as taken" />
          </a>
        ) : (
          <div className="ad-empty">No photo</div>
        )}
      </div>
      <div className="ad-imports__form">
        <div className="ad-imports__dupes">
          <b>{listed.length ? "Already in the shop" : "This was already in the shop"}</b>
          <span>
            {HOW[mark.by]}{" "}
            {listed.length > 1
              ? "These listings share it: compare your photo with them and add to the right one."
              : listed.length
                ? "Compare your photo with the listing. If it is the same item, add it to its stock."
                : `The listing it matched (${draft.title}) is not in the shop any more, so make the full draft.`}
          </span>
          {listed.map((p) => (
            <div key={p.id} className="ad-imports__dupe ad-imports__dupe--listed">
              {p.imageUrl ? <img {...adminPhoto(p.imageUrl, 240)} alt="" /> : <span className="ad-imports__dupe-noimg" />}
              <span className="ad-imports__dupe-name">
                <a href={`/product/${encodeURIComponent(p.id)}`} target="_blank" rel="noreferrer">
                  {p.name}
                </a>
                <small className="ad-muted">
                  {" "}
                  · {p.stockCount ?? 0} in stock{p.hidden ? " · hidden" : ""}
                </small>
              </span>
              <button type="button" className="sh-btn ad-btn-sm" disabled={stopped || !valid} onClick={() => void restock(p)}>
                Add {valid ? count : ""} to its stock
              </button>
            </div>
          ))}
        </div>
        {draft.beingMade && (
          <div className="ad-imports__actions">
            <span className="ad-muted ad-sm" role="status">
              {waiting ? "Waiting for the photo computer to make the full draft." : "The photo computer is making the full draft."} It
              replaces this one when it is done.
            </span>
            {waiting && (
              <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" disabled={busy} onClick={() => void cancelFull()}>
                Cancel the full draft
              </button>
            )}
          </div>
        )}
        <div className="ad-imports__actions">
          {listed.length > 0 && (
            <label className="ad-field ad-imports__howmany">
              <span className="ad-field__top">How many you have</span>
              <input
                className="sh-input"
                inputMode="numeric"
                value={quantity}
                disabled={stopped}
                aria-invalid={!valid}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </label>
          )}
          <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" disabled={stopped} onClick={() => void makeFull()}>
            Make the full draft anyway
          </button>
          <RejectDraft draftId={draft.id} ctx={ctx} busy={stopped} onBusy={setBusy} onDone={onDone} />
        </div>
      </div>
    </section>
  );
}
