import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { money } from "../format";
import type { ShopCategory } from "../types";
import {
  Banner,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  DataTable,
  Drawer,
  EmptyState,
  FormRow,
  LineList,
  SearchInput,
  SectionLabel,
  SelectField,
  StatusBadge,
  Tag,
  TextField,
  Toolbar,
  type Column,
} from "../../components";
import type { Ctx } from "./Screens";
import {
  SCOPE_LABELS,
  SECTION_LABELS,
  isoToShopTime,
  shopTimeLabel,
  shopTimeToIso,
  type SaleDraft,
  type SaleEvent,
  type SalePreview,
  type SaleScope,
} from "./saleEvents";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const DAY = 86_400_000;

interface SalesList {
  enabled: boolean;
  sections: string[];
  sales: SaleEvent[];
}
/** A product a shopper can see, as /products lists it (only what the picker needs). */
interface PickedProduct {
  id: string;
  name: string;
  /** What it sells at now: during a live sale, that sale's price. */
  priceCents: number;
  compareAtCents?: number | null;
  status?: string;
  /** Set while a live sale lowers its price (the server's shownPrice). */
  saleEndsAt?: string;
}

/** Why the sale's exclusions leave this picked product out, or null when the sale lowers it. Mirrors the server's sale-price.ts. */
function leftOutBecause(p: PickedProduct, excludePreorders: boolean, excludeOwnSale: boolean): string | null {
  if (excludePreorders && (p.status === "pre" || p.status === "closed")) return "Pre-order: left out";
  if (excludeOwnSale && !p.saleEndsAt && p.compareAtCents != null && p.compareAtCents > p.priceCents)
    return "Has its own sale price: left out";
  return null;
}

/** The price a picker row shows, saying when it is a live sale's rather than the normal one. */
const pickerPrice = (p: PickedProduct) => (p.saleEndsAt ? `${money(p.priceCents)} now, in a live sale` : money(p.priceCents));

const STATE_BADGE = {
  live: { tone: "good", label: "Live" },
  scheduled: { tone: "info", label: "Scheduled" },
  ended: { tone: "neutral", label: "Ended" },
} as const;

/**
 * Admin > Sales (staff and owner): a percent off a chosen set of products, starting and ending by itself. The server works out
 * the sale price wherever a price is shown or charged; Square keeps the normal prices, so nothing has to be put back afterwards.
 */
export function SalesScreen({ ctx }: { ctx: Ctx }) {
  const [list, setList] = useState<SalesList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SaleEvent | "new" | null>(null);
  const [categories, setCategories] = useState<ShopCategory[]>([]);
  const [series, setSeries] = useState<string[]>([]);

  const load = useCallback(() => {
    setError(null);
    api<SalesList>("/admin/sales")
      .then(setList)
      .catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    // the names of what a sale covers; the list still works without them
    api<{ categories: ShopCategory[] }>("/admin/categories")
      .then((r) => setCategories(r.categories))
      .catch(() => undefined);
    api<{ series: { name: string }[] }>("/admin/series")
      .then((r) => setSeries(r.series.map((s) => s.name)))
      .catch(() => undefined);
  }, []);

  const covers = (s: SaleEvent) => {
    if (s.scope === "section") return SECTION_LABELS[s.section ?? ""] ?? s.section;
    if (s.scope === "category") return categories.find((c) => c.id === s.categoryId)?.name ?? "A category";
    if (s.scope === "series") return s.series;
    if (s.scope === "products") return `${s.productIds.length} picked product${s.productIds.length === 1 ? "" : "s"}`;
    return SCOPE_LABELS.all;
  };

  const columns: Column<SaleEvent>[] = [
    {
      key: "name",
      header: "Sale",
      width: "minmax(200px, 1fr)",
      render: (s) => (
        <div>
          <strong>{s.name}</strong>
          <div className="ad-muted">
            {covers(s)} · {s.products} product{s.products === 1 ? "" : "s"}
          </div>
          <div className="ad-muted">
            {shopTimeLabel(s.startsAt)} – {shopTimeLabel(s.endsAt)}
          </div>
        </div>
      ),
    },
    { key: "off", header: "Off", width: "56px", render: (s) => `${s.percentOff}%` },
    {
      key: "state",
      header: "Status",
      width: "96px",
      render: (s) => <StatusBadge tone={STATE_BADGE[s.state].tone}>{STATE_BADGE[s.state].label}</StatusBadge>,
    },
  ];

  const enabled = !!list?.enabled;
  return (
    <div className="ad-stack">
      {list && !enabled && (
        <Banner tone="info">
          Sales are switched off on this server, so no sale changes a price and none can be changed here. The owner turns them on with the
          server's sales setting.
        </Banner>
      )}
      {error && (
        <Banner tone="error" action={{ label: "Retry", onClick: load }}>
          {error}
        </Banner>
      )}
      <p className="ad-muted">
        A percent off a set of products, from one time to another (Calgary time). Prices drop and come back by themselves, the shop's Sale
        section and the home page's “Up to X% off” tile follow, and Square keeps the normal prices.
      </p>
      <Card
        title="Scheduled sales"
        action={
          <Button variant="primary" onClick={() => setEditing("new")} disabled={!enabled}>
            New sale
          </Button>
        }
      >
        <DataTable
          label="Sales"
          columns={columns}
          rows={list?.sales ?? []}
          rowKey={(s) => s.id}
          onRowClick={(s) => setEditing(s)}
          loading={!list && !error}
          minWidth={360}
          empty={
            <EmptyState title="No sales yet">
              Create a sale to take a percent off every product, a menu section, a category, a series or products you pick, for the days you
              choose.
            </EmptyState>
          }
        />
      </Card>
      {editing && list && (
        <SaleDrawer
          sale={editing === "new" ? null : editing}
          enabled={enabled}
          sections={list.sections}
          categories={categories}
          series={series}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            ctx.flash(message);
            load();
          }}
        />
      )}
    </div>
  );
}

/** A category's name with the names above it ("Figures › Prize Figures"), for the picker. */
function categoryOptions(categories: ShopCategory[]) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const path = (c: ShopCategory): string => {
    const parent = c.parentId ? byId.get(c.parentId) : undefined;
    return parent ? `${path(parent)} › ${c.name}` : c.name;
  };
  return categories.map((c) => ({ value: c.id, label: path(c) })).sort((a, b) => a.label.localeCompare(b.label));
}

/** The next whole hour on the shop's clock, as a date-and-time field value. */
const nextHour = () => isoToShopTime(new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000).toISOString());
const plusDays = (local: string, days: number) => {
  const iso = shopTimeToIso(local);
  return iso ? isoToShopTime(new Date(Date.parse(iso) + days * DAY).toISOString()) : "";
};

function SaleDrawer({
  sale,
  enabled,
  sections,
  categories,
  series,
  onClose,
  onSaved,
}: {
  sale: SaleEvent | null;
  enabled: boolean;
  sections: string[];
  categories: ShopCategory[];
  series: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const start = sale ? isoToShopTime(sale.startsAt) : nextHour();
  const [name, setName] = useState(sale?.name ?? "");
  const [percent, setPercent] = useState(String(sale?.percentOff ?? 20));
  const [scope, setScope] = useState<SaleScope>(sale?.scope ?? "all");
  const [section, setSection] = useState(sale?.section ?? sections[0] ?? "");
  const [categoryId, setCategoryId] = useState(sale?.categoryId ?? "");
  const [seriesName, setSeriesName] = useState(sale?.series ?? "");
  const [picked, setPicked] = useState<PickedProduct[]>([]);
  const [excludePreorders, setExcludePreorders] = useState(sale?.excludePreorders ?? true);
  const [excludeOwnSale, setExcludeOwnSale] = useState(sale?.excludeOwnSale ?? true);
  const [startsAt, setStartsAt] = useState(start);
  const [endsAt, setEndsAt] = useState(sale ? isoToShopTime(sale.endsAt) : plusDays(start, 7));
  const [preview, setPreview] = useState<SalePreview | null>(null);
  const [busy, setBusy] = useState<"save" | "end" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ended = sale?.state === "ended";
  const readOnly = !enabled;

  // a saved sale's hand-picked products, by name
  useEffect(() => {
    const ids = sale?.scope === "products" ? sale.productIds : [];
    if (!ids.length) return;
    // /products answers at most 60 at a time
    const pages = Array.from({ length: Math.ceil(ids.length / 60) }, (_, i) => ids.slice(i * 60, i * 60 + 60));
    Promise.all(pages.map((page) => api<{ items: PickedProduct[] }>(`/products?ids=${encodeURIComponent(page.join(","))}&limit=60`)))
      .then((answers) => {
        const byId = new Map(answers.flatMap((r) => r.items).map((p) => [p.id, p]));
        setPicked(ids.map((id) => byId.get(id) ?? { id, name: id, priceCents: 0 }));
      })
      .catch(() => setPicked(ids.map((id) => ({ id, name: id, priceCents: 0 }))));
  }, [sale]);

  const draft = useMemo((): { draft: SaleDraft | null; problem: string | null } => {
    const pct = Number(percent);
    const s = shopTimeToIso(startsAt);
    const e = shopTimeToIso(endsAt);
    if (!name.trim()) return { draft: null, problem: "Give the sale a name." };
    if (!Number.isInteger(pct) || pct < 1 || pct > 90) return { draft: null, problem: "The percent off is a whole number from 1 to 90." };
    if (!s || !e) return { draft: null, problem: "Choose when it starts and ends." };
    if (Date.parse(e) <= Date.parse(s)) return { draft: null, problem: "The end must be after the start." };
    if (scope === "section" && !section) return { draft: null, problem: "Pick a section." };
    if (scope === "category" && !categoryId) return { draft: null, problem: "Pick a category." };
    if (scope === "series" && !seriesName.trim()) return { draft: null, problem: "Pick a series." };
    if (scope === "products" && !picked.length) return { draft: null, problem: "Pick at least one product." };
    return {
      problem: null,
      draft: {
        name: name.trim(),
        percentOff: pct,
        scope,
        section: scope === "section" ? section : null,
        categoryId: scope === "category" ? categoryId : null,
        series: scope === "series" ? seriesName.trim() : null,
        productIds: scope === "products" ? picked.map((p) => p.id) : [],
        excludePreorders,
        excludeOwnSale,
        startsAt: s,
        endsAt: e,
      },
    };
  }, [name, percent, scope, section, categoryId, seriesName, picked, excludePreorders, excludeOwnSale, startsAt, endsAt]);

  // what it covers, worked out by the server as the catalog stands now (a moment after the last change)
  const previewKey = draft.draft ? JSON.stringify({ ...draft.draft, name: "", startsAt: "", endsAt: "" }) : null;
  useEffect(() => {
    if (!previewKey || !draft.draft) {
      setPreview(null);
      return;
    }
    const body = JSON.stringify(draft.draft);
    let stale = false;
    const t = setTimeout(() => {
      api<SalePreview>("/admin/sales/preview", { method: "POST", body })
        .then((r) => !stale && setPreview(r))
        .catch(() => !stale && setPreview(null));
    }, 350);
    return () => {
      stale = true;
      clearTimeout(t);
    };
    // the preview depends on what the sale covers, not on its name or times
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);

  const save = async () => {
    if (!draft.draft) {
      setError(draft.problem);
      return;
    }
    setBusy("save");
    setError(null);
    try {
      await api(sale ? `/admin/sales/${sale.id}` : "/admin/sales", {
        method: sale ? "PATCH" : "POST",
        body: JSON.stringify(draft.draft),
      });
      onSaved(sale ? `Saved ${draft.draft.name}` : `${draft.draft.name} is scheduled`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const endNow = async () => {
    if (!sale) return;
    setBusy("end");
    setError(null);
    try {
      await api(`/admin/sales/${sale.id}/end`, { method: "POST" });
      onSaved(`${sale.name} has ended: prices are back to normal`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!sale) return;
    setBusy("delete");
    try {
      await api(`/admin/sales/${sale.id}`, { method: "DELETE" });
      onSaved(`Deleted ${sale.name}`);
    } catch (e) {
      setConfirmDelete(false);
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const footer = (
    <>
      <div className="ad-row-gap">
        {sale?.state === "live" && (
          <Button variant="ghost" onClick={endNow} loading={busy === "end"} disabled={readOnly || !!busy}>
            End now
          </Button>
        )}
        {sale && (
          <Button variant="danger" onClick={() => setConfirmDelete(true)} disabled={readOnly || !!busy}>
            Delete
          </Button>
        )}
      </div>
      <div className="ad-row-gap">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={save} loading={busy === "save"} disabled={readOnly || ended || !!busy}>
          {sale ? "Save" : "Schedule sale"}
        </Button>
      </div>
    </>
  );

  return (
    <Drawer title={sale ? sale.name : "New sale"} onClose={onClose} footer={footer} footerSpread>
      <div className="ad-stack">
        {ended && <Banner tone="info">This sale has ended. Delete it, or create a new one.</Banner>}
        {error && <Banner tone="error">{error}</Banner>}
        <FormRow>
          <TextField
            label="Name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="Boxing Week"
            disabled={readOnly || ended}
          />
          <TextField
            label="Percent off"
            hint="1 to 90"
            inputMode="numeric"
            value={percent}
            suffix="%"
            onChange={(e) => setPercent(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
            disabled={readOnly || ended}
          />
        </FormRow>
        <SelectField
          label="What it covers"
          value={scope}
          options={(Object.keys(SCOPE_LABELS) as SaleScope[]).map((k) => ({ value: k, label: SCOPE_LABELS[k] }))}
          onChange={(e) => setScope(e.target.value as SaleScope)}
          disabled={readOnly || ended}
        />
        {scope === "section" && (
          <SelectField
            label="Section"
            hint="The products the shop's menu shows under it"
            value={section}
            options={sections.map((k) => ({ value: k, label: SECTION_LABELS[k] ?? k }))}
            onChange={(e) => setSection(e.target.value)}
            disabled={readOnly || ended}
          />
        )}
        {scope === "category" && (
          <SelectField
            label="Category"
            hint="Its subcategories are included"
            value={categoryId}
            placeholder="Choose a category"
            options={categoryOptions(categories)}
            onChange={(e) => setCategoryId(e.target.value)}
            disabled={readOnly || ended}
          />
        )}
        {scope === "series" && (
          <SelectField
            label="Series"
            value={seriesName}
            placeholder="Choose a series"
            options={[...new Set([...series, ...(sale?.series ? [sale.series] : [])])].map((s) => ({ value: s, label: s }))}
            onChange={(e) => setSeriesName(e.target.value)}
            disabled={readOnly || ended}
          />
        )}
        {scope === "products" && (
          <ProductPicker
            picked={picked}
            onChange={setPicked}
            disabled={readOnly || ended}
            excludePreorders={excludePreorders}
            excludeOwnSale={excludeOwnSale}
          />
        )}
        <CheckboxField
          label="Leave out pre-orders"
          checked={excludePreorders}
          onChange={(e) => setExcludePreorders(e.target.checked)}
          disabled={readOnly || ended}
        />
        <CheckboxField
          label="Leave out products that already have their own sale price"
          description="Otherwise the percent comes off their sale price too"
          checked={excludeOwnSale}
          onChange={(e) => setExcludeOwnSale(e.target.checked)}
          disabled={readOnly || ended}
        />
        {/* one under the other: two date-and-time boxes side by side don't fit the drawer */}
        <TextField
          label="Starts"
          type="datetime-local"
          value={startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
          disabled={readOnly || ended || sale?.state === "live"}
        />
        <TextField
          label="Ends"
          type="datetime-local"
          value={endsAt}
          onChange={(e) => setEndsAt(e.target.value)}
          disabled={readOnly || ended}
        />
        <p className="ad-muted">
          Calgary time. Prices drop at the start and are back to normal from the end; the cents taken off are rounded down.
        </p>
        <SectionLabel>What it lowers</SectionLabel>
        {draft.problem ? (
          <p className="ad-muted">{draft.problem}</p>
        ) : !preview ? (
          <p className="ad-muted">Working it out…</p>
        ) : (
          <>
            <p className="ad-muted">
              {preview.total === 0
                ? "No product on the shop matches this yet."
                : `${preview.total} product${preview.total === 1 ? "" : "s"}, ${preview.buyable} in stock now. While it is live the Sale section shows ${
                    preview.total
                  } of them${preview.ownSale ? ` and ${preview.ownSale} with their own sale price` : ""}.`}
            </p>
            {preview.items.length > 0 && (
              <LineList
                rows={preview.items}
                rowKey={(p) => p.id}
                main={(p) => p.name}
                value={(p) => (
                  <span className="ad-row-gap">
                    <s className="ad-muted">{money(p.compareAtCents)}</s>
                    {money(p.salePriceCents)}
                  </span>
                )}
                empty="No products"
              />
            )}
            {preview.total > preview.items.length && <p className="ad-muted">…and {preview.total - preview.items.length} more.</p>}
          </>
        )}
      </div>
      {confirmDelete && sale && (
        <ConfirmDialog
          title={`Delete ${sale.name}?`}
          message={
            sale.state === "live"
              ? "Its products go back to their normal prices straight away. Orders already placed keep the price they were made at."
              : "It won't run. Orders already placed keep the price they were made at."
          }
          confirmLabel="Delete sale"
          danger
          busy={busy === "delete"}
          onConfirm={remove}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </Drawer>
  );
}

/** Hand-picked products: search the shop, tick what the sale covers. */
function ProductPicker({
  picked,
  onChange,
  disabled,
  excludePreorders,
  excludeOwnSale,
}: {
  picked: PickedProduct[];
  onChange: (next: PickedProduct[]) => void;
  disabled: boolean;
  excludePreorders: boolean;
  excludeOwnSale: boolean;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<PickedProduct[] | null>(null);
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setFound(null);
      return;
    }
    let stale = false;
    const t = setTimeout(() => {
      api<{ items: PickedProduct[] }>(`/products?q=${encodeURIComponent(text)}&limit=8`)
        .then((r) => !stale && setFound(r.items))
        .catch(() => !stale && setFound([]));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);
  const chosen = new Set(picked.map((p) => p.id));
  const toggle = (p: PickedProduct) => onChange(chosen.has(p.id) ? picked.filter((x) => x.id !== p.id) : [...picked, p]);
  const note = (p: PickedProduct) => leftOutBecause(p, excludePreorders, excludeOwnSale);
  return (
    <div className="ad-stack">
      <SectionLabel>Products ({picked.length})</SectionLabel>
      {picked.length > 0 ? (
        <div className="ad-tags">
          {picked.map((p) => (
            <Tag key={p.id} onRemove={disabled ? undefined : () => toggle(p)} removeLabel={`Take ${p.name} out of the sale`}>
              {note(p) ? `${p.name} (${note(p)})` : p.name}
            </Tag>
          ))}
        </div>
      ) : (
        <p className="ad-muted">None yet: search for products to add.</p>
      )}
      {!disabled && (
        <>
          {/* in a row, so the search box's flex size sets its width, not its height */}
          <Toolbar>
            <SearchInput label="Find products to add" placeholder="Search by name, series, character…" value={q} onChange={setQ} />
          </Toolbar>
          {found &&
            (found.length ? (
              found.map((p) => (
                <CheckboxField
                  key={p.id}
                  label={p.name}
                  description={[pickerPrice(p), note(p)].filter(Boolean).join(" · ")}
                  checked={chosen.has(p.id)}
                  onChange={() => toggle(p)}
                />
              ))
            ) : (
              <p className="ad-muted">Nothing matches “{q.trim()}”.</p>
            ))}
        </>
      )}
    </div>
  );
}
