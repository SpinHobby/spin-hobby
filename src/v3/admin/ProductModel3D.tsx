import { useCallback, useEffect, useRef, useState } from "react";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import { ModelDialog } from "../storefront/ModelDialog";
import type { ProductModel } from "../types";
import { heightMmOf } from "./modelJobs";
import { ModelJobPanel } from "./ModelJobPanel";
import type { Ctx } from "./Screens";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** The model as staff see it (GET/PUT /admin/products/:id/model): the shoppers' fields, plus whether it is hidden from the website. */
interface StaffModel extends ProductModel {
  hidden: boolean;
  updatedAt: string;
}
type Kind = ProductModel["kind"];

/** What a model can be, and the sentence offered for shoppers (staff can change it). Never assumes the item is a figure. */
const KINDS: { kind: Kind; name: string; suggestion: string }[] = [
  {
    kind: "box",
    name: "Built from photos of the box",
    suggestion: "A 3D model of the box, built from our photos of its sides. The photos show the real thing.",
  },
  {
    kind: "scan",
    name: "Measured from many photos",
    suggestion: "A 3D model measured from many photos of this item. Small details can differ from the real one.",
  },
  {
    kind: "ai",
    name: "Made by AI from photos",
    suggestion:
      "A 3D model made by AI from photos of this item. Parts the photos do not show are the AI's guess: the photos show the real thing.",
  },
];
const suggestionOf = (kind: Kind) => KINDS.find((k) => k.kind === kind)!.suggestion;

interface Form {
  url: string;
  kind: Kind;
  label: string;
  heightCm: string;
  posterUrl: string;
  hidden: boolean;
}
const formOf = (m: StaffModel | null): Form =>
  m
    ? {
        url: m.url,
        kind: m.kind,
        label: m.label,
        heightCm: m.heightMm == null ? "" : String(m.heightMm / 10),
        posterUrl: m.posterUrl ?? "",
        hidden: m.hidden,
      }
    : { url: "", kind: "box", label: suggestionOf("box"), heightCm: "", posterUrl: "", hidden: false };

/**
 * A product's 3D model, in its admin page below the photos: the web address of the model file (kept outside the shop), what it is, the
 * sentence shoppers see with it, the item's real height, and "Hide from the website". Preview opens the same full-screen view shoppers get.
 * Where the website shows 3D models (features.ts product3d), the section starts with "Start 3D" (ModelJobPanel.tsx: the photo computer
 * finds photos from different sides and makes the model), and these fields sit under "Set it by hand".
 *
 * Developers: GET/PUT/DELETE /admin/products/:id/model (server AdminProductModelsController). PUT replaces the whole model, so every field
 * is sent each time (`hidden` included). The server checks the address (https, path ending in .glb) and never fetches the file.
 */
export function ProductModel3D({ ctx, productId, name }: { ctx: Ctx; productId: string; name: string }) {
  const base = `/admin/products/${encodeURIComponent(productId)}/model`;
  const [saved, setSaved] = useState<StaffModel | null | undefined>(undefined);
  const [form, setForm] = useState<Form>(formOf(null));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [preview, setPreview] = useState<ProductModel | null>(null);

  useEffect(() => {
    let current = true;
    api<{ model: StaffModel | null }>(base)
      .then((r) => {
        if (!current) return;
        setSaved(r.model);
        setForm(formOf(r.model));
      })
      .catch((e) => current && setError(errMsg(e)));
    return () => {
      current = false;
    };
  }, [base]);
  // a 3D job has just made a model (the server wrote it as this product's model, hidden, unless the product showed another one), or
  // staff put a made model on the product (POST /admin/model-jobs/:jobId/use): read it again; the 3D job section says "Reading…"
  // meanwhile, and offers to read it again if this fails (until then it cannot show, hide or remove the model)
  const [modelRead, setModelRead] = useState<"" | "reading" | "failed">("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const reload = useCallback(() => {
    setModelRead("reading");
    api<{ model: StaffModel | null }>(base)
      .then((r) => {
        if (!alive.current) return;
        setSaved(r.model);
        setForm(formOf(r.model));
        setModelRead("");
      })
      .catch((e) => {
        if (!alive.current) return;
        setError(errMsg(e));
        setModelRead("failed");
      });
  }, [base]);

  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  // a new kind brings its own suggested sentence, unless staff already wrote their own
  const setKind = (kind: Kind) =>
    setForm((f) => ({ ...f, kind, label: !f.label.trim() || f.label === suggestionOf(f.kind) ? suggestionOf(kind) : f.label }));

  /** The form as a model, or a message saying what to fix. */
  const checked = (): ProductModel | string => {
    const url = form.url.trim();
    if (!url) return "Paste the model file's web address.";
    const label = form.label.trim();
    const chars = [...label].length; // characters, as the server and database count them (an emoji is one)
    if (chars < 10 || chars > 300) return "Write the sentence shoppers see with the model (10 to 300 characters).";
    const heightMm = heightMmOf(form.heightCm);
    if (heightMm === undefined) return "Give the real height in cm (0.5 to 300), or leave it blank.";
    return { url, kind: form.kind, label, heightMm, posterUrl: form.posterUrl.trim() || null };
  };

  const save = async () => {
    const model = checked();
    if (typeof model === "string") return setError(model);
    setBusy("Saving the 3D model…");
    setError("");
    try {
      const r = await api<{ model: StaffModel }>(base, { method: "PUT", body: JSON.stringify({ ...model, hidden: form.hidden }) });
      setSaved(r.model);
      setForm(formOf(r.model));
      ctx.flash(r.model.hidden ? "3D model saved, hidden from the website" : "3D model saved");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  /** Show (hidden false) or hide the saved model on the website: the same PUT as Save, with the saved fields as they are. */
  const showSaved = async (hidden: boolean) => {
    if (!saved) return;
    setBusy(hidden ? "Hiding the 3D model…" : "Showing the 3D model on the website…");
    setError("");
    try {
      const { url, kind, label, heightMm, posterUrl } = saved;
      const r = await api<{ model: StaffModel }>(base, {
        method: "PUT",
        body: JSON.stringify({ url, kind, label, heightMm, posterUrl, hidden }),
      });
      setSaved(r.model);
      setForm(formOf(r.model));
      ctx.flash(r.model.hidden ? "3D model hidden from the website" : "3D model shown on the website");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const remove = async () => {
    setConfirmRemove(false);
    setBusy("Removing the 3D model…");
    setError("");
    try {
      await api<{ removed: boolean }>(base, { method: "DELETE" });
      setSaved(null);
      setForm(formOf(null));
      ctx.flash("3D model removed");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const openPreview = () => {
    const model = checked();
    if (typeof model === "string") return setError(model);
    setError("");
    setPreview(model);
  };

  const jobs = isOn("product3d"); // Start 3D, where the website shows 3D models

  if (saved === undefined)
    return (
      <section className="ad-model3d" aria-label="3D model">
        <span className="ad-label" style={{ margin: 0 }}>
          3D model
        </span>
        <span className="ad-muted ad-sm">{error || "Loading…"}</span>
      </section>
    );

  // the fields that existed before Start 3D: under "Set it by hand" where Start 3D is shown
  const byHand = (
    <>
      <span className="ad-muted ad-sm">
        A 3D model shoppers can turn round on the product page; with its real height they can also see it on their own shelf in AR. Paste
        the web address of the model file: a .glb file at an https:// address. The shop keeps only the address, never the file.
        {!isOn("product3d") && " This copy of the website does not show 3D models yet (features.ts: product3d)."}
      </span>
      <label className="ad-field">
        <span className="ad-field__top">Model file address (.glb)</span>
        <input
          className="sh-input"
          type="url"
          inputMode="url"
          placeholder="https://…/model.glb"
          value={form.url}
          onChange={(e) => set({ url: e.target.value })}
        />
      </label>
      <label className="ad-field">
        <span className="ad-field__top">What it is</span>
        <select className="sh-input" value={form.kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.name}
            </option>
          ))}
        </select>
      </label>
      <label className="ad-field">
        <span className="ad-field__top">
          Sentence shown to shoppers with the model <small className="ad-muted">{[...form.label.trim()].length}/300</small>
        </span>
        <textarea className="sh-input" rows={2} maxLength={300} value={form.label} onChange={(e) => set({ label: e.target.value })} />
      </label>
      <div className="ad-model3d__row">
        <label className="ad-field">
          <span className="ad-field__top">
            Real height in cm <small className="ad-muted">(optional; without it there is no AR view)</small>
          </span>
          <input
            className="sh-input"
            type="number"
            inputMode="decimal"
            min={0.5}
            max={300}
            step={0.1}
            value={form.heightCm}
            onChange={(e) => set({ heightCm: e.target.value })}
          />
        </label>
        <label className="ad-field">
          <span className="ad-field__top">
            Still picture address <small className="ad-muted">(optional, shown while the model loads)</small>
          </span>
          <input
            className="sh-input"
            type="url"
            inputMode="url"
            value={form.posterUrl}
            onChange={(e) => set({ posterUrl: e.target.value })}
          />
        </label>
      </div>
      <label className="ad-sm">
        <input type="checkbox" checked={form.hidden} onChange={(e) => set({ hidden: e.target.checked })} /> Hide from the website (kept
        here)
      </label>
      <div className="ad-row-gap">
        <button type="button" className="sh-btn ad-btn-sm" onClick={() => void save()} disabled={!!busy}>
          Save
        </button>
        <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={openPreview} disabled={!!busy}>
          Preview
        </button>
        {saved &&
          (confirmRemove ? (
            <>
              <button type="button" className="ad-link" style={{ color: "var(--red)" }} onClick={() => void remove()} disabled={!!busy}>
                Remove the 3D model?
              </button>
              <button type="button" className="ad-link" onClick={() => setConfirmRemove(false)} disabled={!!busy}>
                Keep it
              </button>
            </>
          ) : (
            <button type="button" className="ad-link" onClick={() => setConfirmRemove(true)} disabled={!!busy}>
              Remove
            </button>
          ))}
      </div>
      {confirmRemove && (
        <span className="ad-muted ad-sm">Removing forgets the address here; the model file itself, kept elsewhere, is not touched.</span>
      )}
    </>
  );

  return (
    <section className="ad-model3d" aria-label="3D model">
      <span className="ad-label" style={{ margin: 0 }}>
        3D model {saved && <span className="sh-chip">{saved.hidden ? "Hidden from the website" : "On the website"}</span>}
      </span>
      {jobs && (
        <ModelJobPanel
          productId={productId}
          name={name}
          saved={saved}
          onMade={reload}
          modelRead={modelRead}
          onShow={showSaved}
          onRemove={remove}
          savingModel={!!busy}
        />
      )}
      {jobs ? (
        <details className="ad-model3d__byhand">
          <summary className="ad-sm">Set it by hand</summary>
          {byHand}
        </details>
      ) : (
        byHand
      )}
      {busy && (
        <span className="ad-muted ad-sm" role="status">
          {busy}
        </span>
      )}
      {error && (
        <span className="ad-error" role="alert">
          {error}
        </span>
      )}
      {preview && <ModelDialog model={preview} name={name} onClose={() => setPreview(null)} />}
    </section>
  );
}
