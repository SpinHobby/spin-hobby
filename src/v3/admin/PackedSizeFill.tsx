import { memo, useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { Banner, Button, CheckboxField, ConfirmDialog, Dialog } from "../../components";
import { announce } from "../../components/hooks";
import { api } from "../../lib/api";
import { money } from "../format";
import { photo } from "../photo";
import {
  BLANK_SIZE,
  groupUnsized,
  isBlankSize,
  isPartOk,
  readPackedSize,
  type PackedSize,
  type PackedSizeForm,
  type PackedSizes,
  type SizeGroup,
  type UnsizedProduct,
} from "./packedSize";

/** The most products the server saves in one request. */
const BATCH = 200;

const PARTS = [
  { key: "parcelWeightG", label: "Weight in grams", caption: "Weight (g)", short: "g" },
  { key: "parcelLengthCm", label: "Length in cm", caption: "Length (cm)", short: "L" },
  { key: "parcelWidthCm", label: "Width in cm", caption: "Width (cm)", short: "W" },
  { key: "parcelHeightCm", label: "Height in cm", caption: "Height (cm)", short: "H" },
] as const;

/** A size typed for a product and not saved yet. The product is kept with it: it may leave the list while this is open. */
type Draft = { product: UnsizedProduct; form: PackedSizeForm };

const BAD_PART = "Each part is a whole number from 1 to 100,000, or blank.";
const products = (n: number) => `${n} product${n === 1 ? "" : "s"}`;

/**
 * Admin > Settings: the products couriers price by the shop's default size, to fill in many at once: a size for a whole category, one
 * size for the ticked products, or one typed in a row. Nothing is suggested or filled in: a wrong size changes what shoppers pay.
 */
export function PackedSizeFill({
  data,
  refresh,
  onCategorySized,
  onClose,
}: {
  data: PackedSizes;
  /** Asks the server for `data` again and gives the new answer. */
  refresh: () => Promise<PackedSizes>;
  onCategorySized?: (categoryId: string, size: PackedSize) => void;
  onClose: () => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [categoryDrafts, setCategoryDrafts] = useState<Record<string, PackedSizeForm>>({});
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [shared, setShared] = useState(BLANK_SIZE);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [leaving, setLeaving] = useState(false);

  const { usingDefault, categories } = data;
  const groups = useMemo(() => groupUnsized(usingDefault, categories ?? []), [usingDefault, categories]);
  const listed = useMemo(() => new Set(usingDefault.map((p) => p.id)), [usingDefault]);
  const unsaved = Object.values(drafts).filter((d) => !isBlankSize(d.form));
  /** Typed here, but the product has a size by now (its category's, or set on another screen). */
  const sizedSince = unsaved.filter((d) => !listed.has(d.product.id));
  const unsavedCategories = (categories ?? []).filter((c) => categoryDrafts[c.id] && !isBlankSize(categoryDrafts[c.id]));
  const shown = [...usingDefault, ...sizedSince.map((d) => d.product)];
  const chosen = shown.filter((p) => ticked.has(p.id));
  const unsavedCount = unsaved.length + unsavedCategories.length;
  /** A shared size typed for ticked products and not applied to them. */
  const unapplied = chosen.length > 0 && !isBlankSize(shared);
  const wouldLose = unsavedCount > 0 || unapplied;

  useEffect(() => {
    if (!wouldLose) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [wouldLose]);

  const type = useCallback(
    (product: UnsizedProduct, key: keyof PackedSizeForm, value: string) =>
      setDrafts((cur) => ({ ...cur, [product.id]: { product, form: { ...(cur[product.id]?.form ?? BLANK_SIZE), [key]: value } } })),
    [],
  );
  const tick = useCallback(
    (ids: string[], on: boolean) =>
      setTicked((cur) => {
        const next = new Set(cur);
        for (const id of ids)
          if (on) next.add(id);
          else next.delete(id);
        return next;
      }),
    [],
  );

  const applyShared = () => {
    if (!readPackedSize(shared)) return setMessage({ tone: "error", text: BAD_PART });
    const typed = Object.fromEntries(Object.entries(shared).filter(([, v]) => v.trim()));
    setDrafts((cur) => ({
      ...cur,
      ...Object.fromEntries(chosen.map((p) => [p.id, { product: p, form: { ...(cur[p.id]?.form ?? BLANK_SIZE), ...typed } }])),
    }));
    setTicked(new Set());
    setMessage(null);
    announce(`Filled in for ${products(chosen.length)}. Not saved yet.`);
  };

  /** Runs one save and then reads the list again, whatever came of it. What was typed is only dropped by `work`, once it is saved. */
  const save = async (what: string, work: () => Promise<{ tone: "success" | "error"; text: string }>) => {
    setBusy(what);
    setMessage(null);
    let outcome: { tone: "success" | "error"; text: string };
    try {
      outcome = await work();
    } catch (e) {
      // the server names a product it does not know by its id
      let text = e instanceof Error ? e.message : "Something went wrong";
      for (const d of unsaved) text = text.replace(d.product.id, () => d.product.name);
      outcome = { tone: "error", text };
    }
    await refresh().catch(() => {
      if (outcome.tone === "success")
        outcome = { tone: "error", text: `${outcome.text} The list could not be read again: close it and open it again.` };
    });
    setMessage(outcome);
    setBusy(null);
  };

  const saveProducts = () => {
    const items = unsaved.map((d) => ({ draft: d, size: readPackedSize(d.form) }));
    if (items.some((i) => !i.size))
      return setMessage({ tone: "error", text: `Nothing was saved. ${BAD_PART} The wrong ones are marked in red.` });
    void save("products", async () => {
      const now = new Set((await refresh()).usingDefault.map((p) => p.id));
      const changed = unsaved.filter((d) => listed.has(d.product.id) && !now.has(d.product.id)).length;
      if (changed)
        return {
          tone: "error",
          text: `Nothing was saved. ${products(changed)} got a size somewhere else while this was open: look at the top of the list, then save again.`,
        };
      for (let i = 0; i < items.length; i += BATCH) {
        const batch = items.slice(i, i + BATCH);
        const request = api("/admin/shipping/packed-sizes", {
          method: "PUT",
          body: JSON.stringify({
            items: batch.map(({ draft, size }) => ({
              id: draft.product.id,
              weightG: size!.parcelWeightG,
              lengthCm: size!.parcelLengthCm,
              widthCm: size!.parcelWidthCm,
              heightCm: size!.parcelHeightCm,
            })),
          }),
        });
        await request.catch((e: unknown) => {
          if (!i) throw e;
          // the server speaks of this part only: the parts before it are saved
          const reason = (e instanceof Error ? e.message : "Something went wrong").replace(/\s*Nothing was saved\.?/, "");
          const left = items.length - i;
          throw new Error(`Saved ${products(i)}. The other ${left} ${left === 1 ? "was" : "were"} not saved: ${reason}`);
        });
        // what was typed in a saved row meanwhile stays, unsaved
        setDrafts((cur) =>
          Object.fromEntries(
            Object.entries(cur).filter(([id, d]) => !batch.some((b) => b.draft.product.id === id && b.draft.form === d.form)),
          ),
        );
      }
      return { tone: "success", text: `Saved the size of ${products(items.length)}.` };
    });
  };

  const saveCategory = ({ category, label }: SizeGroup) => {
    const form = categoryDrafts[category!.id] ?? BLANK_SIZE;
    const size = readPackedSize(form);
    if (!size) return setMessage({ tone: "error", text: `Nothing was saved. ${BAD_PART}` });
    void save(category!.id, async () => {
      if (!(await refresh()).categories?.some((c) => c.id === category!.id))
        return { tone: "error", text: `Nothing was saved. ${label} got a size somewhere else while this was open.` };
      await api(`/admin/categories/${category!.id}`, { method: "PUT", body: JSON.stringify(size) });
      setCategoryDrafts((cur) => (cur[category!.id] === form ? { ...cur, [category!.id]: BLANK_SIZE } : cur));
      onCategorySized?.(category!.id, size);
      return { tone: "success", text: `Saved the size of ${label}.` };
    });
  };

  const title = `Products without a packed size · ${data.counts.shop}`;
  if (!categories)
    return (
      <Dialog title={title} onClose={onClose}>
        <p>
          The shop's server can't save many sizes at once yet, so this is only the list. Give their category a size in Categories, or one
          product its own in Products.
        </p>
        <ul className="ad-shipping__places">
          {usingDefault.map((p) => (
            <li key={p.id} className="ad-kv">
              <span>{p.name}</span>
              <span className="ad-muted ad-sm">{p.category ?? "No category"}</span>
            </li>
          ))}
        </ul>
      </Dialog>
    );

  const row = (p: UnsizedProduct) => (
    <ProductRow key={p.id} product={p} form={drafts[p.id]?.form ?? BLANK_SIZE} ticked={ticked.has(p.id)} onType={type} onTick={tick} />
  );
  const now = usingDefault[0]?.size;
  const close = () => (wouldLose ? setLeaving(true) : onClose());
  return (
    <>
      <Dialog
        title={title}
        size="lg"
        onClose={close}
        footer={
          <>
            {message && (
              <div className="ad-fill__message">
                <Banner tone={message.tone}>{message.text}</Banner>
              </div>
            )}
            <span className="ad-muted ad-sm" style={{ marginRight: "auto", alignSelf: "center" }}>
              {unsavedCount ? `Not saved yet: ${unsavedCount}` : unapplied ? "Not applied to the ticked products yet" : "Nothing unsaved"}
            </span>
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
            <Button onClick={saveProducts} disabled={!unsaved.length || !!busy} loading={busy === "products"}>
              {unsaved.length ? `Save ${products(unsaved.length)}` : "Save"}
            </Button>
          </>
        }
      >
        <div className="ad-fill" onKeyDown={moveBetweenRows}>
          <p>
            The packed size is the shipping box, not the figure. A part left blank comes from the category, then the shop's default.
            {now && ` Couriers price all of these as ${now.weightG} g, ${now.lengthCm} × ${now.widthCm} × ${now.heightCm} cm.`}
          </p>
          {shown.length === 0 && <p>Every product shoppers can see has a size.</p>}
          {shown.length > 0 && (
            <form
              className="ad-fill__apply"
              aria-label="One size for the ticked products"
              onSubmit={(e) => {
                e.preventDefault();
                if (chosen.length && !isBlankSize(shared)) applyShared();
              }}
            >
              <span className="ad-sm">{chosen.length ? `${products(chosen.length)} ticked` : "Tick products to give them one size"}</span>
              <SizeBoxes of="the ticked products" form={shared} onType={(key, v) => setShared((cur) => ({ ...cur, [key]: v }))} captions />
              <Button type="submit" variant="ghost" size="sm" disabled={!chosen.length || isBlankSize(shared)}>
                Apply to ticked
              </Button>
            </form>
          )}
          {sizedSince.length > 0 && (
            <section className="ad-fill__group" aria-label="These have a size now">
              <h3>These have a size now · {sizedSince.length}</h3>
              <p className="ad-muted ad-sm">
                From their category, or set on another screen. Saving gives them what you typed instead; clear the boxes to leave them.
              </p>
              {sizedSince.map((d) => row(d.product))}
            </section>
          )}
          {groups.map((g) => (
            <section key={g.key} className="ad-fill__group" aria-label={g.label}>
              {g.products.length ? <GroupTick group={g} ticked={ticked} onTick={tick} /> : <h3>{g.label}</h3>}
              {g.category ? (
                <form
                  className="ad-fill__category"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!busy && !isBlankSize(categoryDrafts[g.key] ?? BLANK_SIZE)) saveCategory(g);
                  }}
                >
                  <span>
                    Set a size for all {g.category.products} in {g.category.name}
                    {g.category.products > g.products.length && <small className="ad-muted"> (with its subcategories)</small>}
                  </span>
                  <SizeBoxes
                    of={g.label}
                    form={categoryDrafts[g.key] ?? BLANK_SIZE}
                    onType={(key, v) => setCategoryDrafts((cur) => ({ ...cur, [g.key]: { ...(cur[g.key] ?? BLANK_SIZE), [key]: v } }))}
                  />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    disabled={!!busy || isBlankSize(categoryDrafts[g.key] ?? BLANK_SIZE)}
                    loading={busy === g.key}
                  >
                    Save category
                  </Button>
                </form>
              ) : (
                <p className="ad-muted ad-sm">
                  {g.products[0].category
                    ? "Only Square's category, which can't hold a size. Size the products here, or move them into one of your categories first."
                    : "No category to give a size to. Size the products here, or put them in one of your categories first."}
                </p>
              )}
              {g.products.map(row)}
            </section>
          ))}
        </div>
      </Dialog>
      {leaving && (
        <ConfirmDialog
          title="Close without saving?"
          message={[
            unsavedCount && `${unsavedCount} typed size${unsavedCount === 1 ? " is" : "s are"} not saved and will be lost.`,
            unapplied && `The size typed for the ticked products (${chosen.length}) is not applied and will be lost.`,
          ]
            .filter(Boolean)
            .join(" ")}
          confirmLabel="Close without saving"
          cancelLabel="Keep editing"
          danger
          onConfirm={onClose}
          onCancel={() => setLeaving(false)}
        />
      )}
    </>
  );
}

/** Enter and the up and down arrows go to the same box of the next or previous product, as in a spreadsheet. */
function moveBetweenRows(e: KeyboardEvent<HTMLElement>) {
  const step = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
  const box = e.target as HTMLInputElement;
  const column = box.dataset?.column;
  if (!step || !column) return;
  e.preventDefault();
  const boxes = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>(`input[data-column="${column}"]`));
  const next = boxes[boxes.indexOf(box) + step];
  next?.focus();
  if (next && next.type !== "checkbox") next.select();
}

function SizeBoxes({
  of,
  form,
  onType,
  captions = false,
  columns = false,
}: {
  /** What the size is for, said to screen readers after each box's name. */
  of: string;
  form: PackedSizeForm;
  onType: (key: keyof PackedSizeForm, value: string) => void;
  /** Writes each box's name above it. */
  captions?: boolean;
  /** The boxes are a product row's: see moveBetweenRows. */
  columns?: boolean;
}) {
  return (
    <div className="ad-fill__boxes">
      {PARTS.map(({ key, label, caption, short }) => {
        const box: ReactNode = (
          <input
            key={key}
            className="sh-input"
            inputMode="numeric"
            autoComplete="off"
            placeholder={short}
            aria-label={`${label}, ${of}`}
            aria-invalid={!isPartOk(form[key]) || undefined}
            data-column={columns ? key : undefined}
            value={form[key]}
            onChange={(e) => onType(key, e.target.value)}
          />
        );
        return captions ? (
          <label key={key}>
            {caption}
            {box}
          </label>
        ) : (
          box
        );
      })}
    </div>
  );
}

function GroupTick({
  group,
  ticked,
  onTick,
}: {
  group: SizeGroup;
  ticked: ReadonlySet<string>;
  onTick: (ids: string[], on: boolean) => void;
}) {
  const ids = group.products.map((p) => p.id);
  const on = ids.filter((id) => ticked.has(id)).length;
  return (
    <h3>
      <CheckboxField
        label={`${group.label} · ${ids.length}`}
        aria-label={`Tick all ${ids.length} in ${group.label}`}
        checked={on === ids.length}
        indeterminate={on > 0 && on < ids.length}
        onChange={(e) => onTick(ids, e.target.checked)}
      />
    </h3>
  );
}

/** Kept as it is while other rows are typed in: the list can hold hundreds. */
const ProductRow = memo(function ProductRow({
  product: p,
  form,
  ticked,
  onType,
  onTick,
}: {
  product: UnsizedProduct;
  form: PackedSizeForm;
  ticked: boolean;
  onType: (product: UnsizedProduct, key: keyof PackedSizeForm, value: string) => void;
  onTick: (ids: string[], on: boolean) => void;
}) {
  return (
    <div className={`ad-fill__row ${isBlankSize(form) ? "" : "is-unsaved"}`}>
      <input
        type="checkbox"
        aria-label={`Tick ${p.name}`}
        data-column="tick"
        checked={ticked}
        onChange={(e) => onTick([p.id], e.target.checked)}
      />
      <span className={`sh-thumb ${p.imageUrl ? "" : "sh-ph sh-ph--xs"}`} style={{ width: 44, height: 44, borderRadius: 9 }}>
        {p.imageUrl && <img {...photo(p.imageUrl, 88)} alt="" loading="lazy" />}
      </span>
      <span className="ad-fill__name">
        {p.name}
        <small>{[p.priceCents !== undefined && money(p.priceCents), p.productType].filter(Boolean).join(" · ")}</small>
      </span>
      <SizeBoxes of={p.name} form={form} onType={(key, value) => onType(p, key, value)} columns />
    </div>
  );
});
