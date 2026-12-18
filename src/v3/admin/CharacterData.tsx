import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { photo } from "../photo";
import { Banner, Button, Card, DataTable, EmptyState, Pagination, ProgressBar, Skeleton, StatusBadge, type Column } from "../../components";
import { EMPTY_FILTERS, DEFAULT_SORT, useCatalog } from "./catalog";
import { FACES_NEEDED, useCharacterHealth, type CharacterRow } from "./characterHealth";
import type { Ctx } from "./Screens";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const PAGE_SIZE = 50;
const LIST_ID = "ad-character-names";
// only items a shopper can buy now
const BUYABLE = { ...EMPTY_FILTERS, status: ["in", "low"] as typeof EMPTY_FILTERS.status };

const weekLabel = (monday: string) => new Date(`${monday}T12:00:00`).toLocaleDateString("en-CA", { month: "short", day: "numeric" });

/**
 * Admin > Character data: how many buyable items have a character and a series, which characters could make a faces row, and how many
 * items were added each week. Below that, a list of buyable items with no character to fill in quickly. Nothing here changes what
 * shoppers see.
 */
export function CharacterDataScreen({ ctx }: { ctx: Ctx }) {
  const health = useCharacterHealth();
  const h = health.data;
  return (
    <>
      <p className="ad-muted ad-sm" style={{ margin: "0 0 12px" }}>
        See how complete the character names are, then fill in the missing ones below. Pick a name from the suggestions when one fits, so
        the same character is not spelled two ways.
      </p>
      {health.error && (
        <Banner tone="error" action={{ label: "Retry", onClick: health.reload }}>
          {health.error}
        </Banner>
      )}
      <Card title="Where the data stands" padded>
        {!h ? (
          health.loading ? (
            <Skeleton height={60} />
          ) : null
        ) : (
          <>
            <p style={{ margin: "0 0 6px" }}>
              <b>{h.totalBuyable}</b> items can be bought now. <b>{h.withCharacter}</b> of them have a character and <b>{h.withSeries}</b>{" "}
              have a series.
            </p>
            <p style={{ margin: 0 }}>
              Characters ready for the faces row: <b>{h.charactersReady}</b> (needs {FACES_NEEDED}){" "}
              {h.charactersReady >= FACES_NEEDED ? (
                <StatusBadge tone="good">Enough</StatusBadge>
              ) : (
                <StatusBadge tone="warn">Not yet</StatusBadge>
              )}
            </p>
            <p className="ad-muted ad-sm" style={{ margin: "6px 0 0" }}>
              Ready means 2 or more pieces in stock and a face point set on the first photo of an in-stock piece.
            </p>
          </>
        )}
      </Card>

      <Card title="Characters" padded>
        {h && <CharacterTable rows={h.characters} />}
        {!h && health.loading && <Skeleton height={80} />}
      </Card>

      <Card title="Items added per week" padded>
        {h ? (
          <>
            <p className="ad-muted ad-sm" style={{ margin: "0 0 10px" }}>
              The last 8 weeks, newest last. Items from one import share the same minute, so a big same-minute batch is a bulk import, not a
              week of new finds. A &quot;new this week&quot; row would then show the import, so these numbers tell us whether to build it.
            </p>
            {h.addedPerWeek.map((w, i) => (
              <div key={w.weekStart} className="ad-line">
                <span className="ad-line__main">
                  Week of {weekLabel(w.weekStart)}
                  {i === h.addedPerWeek.length - 1 ? " (this week)" : ""}
                </span>
                <span className="ad-muted ad-sm">
                  {w.count} added · largest same-minute batch {w.largestSameMinuteBatch}
                </span>
              </div>
            ))}
          </>
        ) : (
          health.loading && <Skeleton height={80} />
        )}
      </Card>

      <datalist id={LIST_ID}>
        {(h?.characterSuggestions ?? []).map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <FillMissing ctx={ctx} onSaved={health.reload} />
    </>
  );
}

function CharacterTable({ rows }: { rows: CharacterRow[] }) {
  const columns: Column<CharacterRow>[] = [
    { key: "name", header: "Character", width: "minmax(140px, 2fr)", render: (r) => r.name },
    { key: "series", header: "Series", width: "minmax(120px, 2fr)", render: (r) => r.series ?? "None" },
    { key: "in", header: "In stock", width: "80px", align: "right", render: (r) => r.inStock },
    { key: "total", header: "Total", width: "70px", align: "right", render: (r) => r.total },
    { key: "face", header: "Face point", width: "90px", render: (r) => (r.hasFacePoint ? "Yes" : "No") },
    { key: "spell", header: "Other spellings", width: "minmax(120px, 2fr)", render: (r) => r.spellings?.join(", ") ?? "" },
  ];
  return (
    <>
      <DataTable
        label="Characters"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.key}
        minWidth={640}
        empty={<EmptyState>No product has a character yet. Fill some in below.</EmptyState>}
      />
      {rows.length >= 200 && <p className="ad-muted ad-sm">Showing the 200 with the most in stock.</p>}
    </>
  );
}

type RowState = { state: "saving" | "saved" | "error"; message?: string };

/**
 * Buyable items with no character, 50 at a time. The server list cannot filter on "no character", so each page is filtered here:
 * a page can show fewer than 50 rows, and the next page may have more.
 */
function FillMissing({ ctx, onSaved }: { ctx: Ctx; onSaved: () => void }) {
  const [page, setPage] = useState(1);
  const catalog = useCatalog(BUYABLE, DEFAULT_SORT, page - 1, PAGE_SIZE);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [state, setState] = useState<Record<string, RowState>>({});
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);

  const items = catalog.data?.items;
  // saved rows stay on screen (marked) until the page changes, so the list does not jump under the admin's hands
  const rows = useMemo(() => (items ?? []).filter((p) => !p.character?.trim() || state[p.id]?.state === "saved"), [items, state]);
  const changed = rows.filter((p) => (drafts[p.id] ?? "").trim() && state[p.id]?.state !== "saved");
  useEffect(() => setState({}), [page]);

  const save = async (id: string) => {
    const value = (drafts[id] ?? "").trim();
    if (!value) return false;
    setState((s) => ({ ...s, [id]: { state: "saving" } }));
    try {
      await api(`/admin/products/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ character: value }) });
      setState((s) => ({ ...s, [id]: { state: "saved" } }));
      return true;
    } catch (e) {
      setState((s) => ({ ...s, [id]: { state: "error", message: errMsg(e) } }));
      return false;
    }
  };
  const saveAll = async () => {
    const ids = changed.map((p) => p.id);
    let failed = 0;
    for (let i = 0; i < ids.length; i++) {
      setProgress({ done: i, of: ids.length });
      if (!(await save(ids[i]))) failed++;
    }
    setProgress(null);
    onSaved();
    catalog.refresh();
    ctx.flash(failed ? `Saved ${ids.length - failed}, ${failed} failed (see the rows)` : `Saved ${ids.length}`);
  };
  const saveOne = async (id: string) => {
    if (await save(id)) {
      onSaved();
      catalog.refresh();
    }
  };

  return (
    <Card title="Items with no character" padded>
      <p className="ad-muted ad-sm" style={{ margin: "0 0 10px" }}>
        Buyable items that have no character, newest first. Type the name or pick one from the suggestions, then Save. Use the spelling
        already in use. The list is filtered on this page of {PAGE_SIZE}, so a page can show fewer rows than that.
      </p>
      {catalog.error && (
        <Banner tone="error" action={{ label: "Retry", onClick: catalog.refresh }}>
          {catalog.error}
        </Banner>
      )}
      {progress && <ProgressBar value={(progress.done / progress.of) * 100} label={`Saving ${progress.done + 1} of ${progress.of}`} />}
      {catalog.loading && !catalog.data ? (
        <Skeleton height={80} />
      ) : rows.length === 0 && catalog.data ? (
        <EmptyState>Every buyable item on this page already has a character.</EmptyState>
      ) : (
        rows.map((p) => {
          const st = state[p.id];
          return (
            <div key={p.id} className="ad-line">
              {p.images[0] ? (
                <img {...photo(p.images[0], 96)} alt="" width={48} height={48} style={{ objectFit: "cover", borderRadius: 6 }} />
              ) : (
                <span style={{ width: 48 }} aria-hidden />
              )}
              <span className="ad-line__main">
                {p.name}
                <br />
                <small className="ad-muted">{p.series ?? "No series"}</small>
              </span>
              <input
                className="sh-input"
                style={{ maxWidth: 220 }}
                list={LIST_ID}
                maxLength={120}
                aria-label={`Character for ${p.name}`}
                placeholder="Character"
                value={drafts[p.id] ?? ""}
                disabled={st?.state === "saving" || st?.state === "saved"}
                onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
              />
              {st?.state === "saved" ? (
                <StatusBadge tone="good">Saved</StatusBadge>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={st?.state === "saving"}
                  disabled={!(drafts[p.id] ?? "").trim() || !!progress}
                  onClick={() => saveOne(p.id)}
                >
                  Save
                </Button>
              )}
              {st?.state === "error" && (
                <span className="ad-sm" style={{ color: "var(--red)" }} role="alert">
                  Not saved: {st.message}
                </span>
              )}
            </div>
          );
        })
      )}
      <div style={{ display: "flex", gap: 12, alignItems: "center", margin: "12px 0" }}>
        <Button disabled={changed.length === 0 || !!progress} onClick={saveAll}>
          {changed.length ? `Save all changed (${changed.length})` : "Save all changed"}
        </Button>
      </div>
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={catalog.data?.total ?? 0}
        onPage={(p) => {
          const lost = changed.length;
          if (lost && !window.confirm(`${lost} typed name${lost === 1 ? " is" : "s are"} not saved yet. Leave this page anyway?`)) return;
          setDrafts({});
          setPage(p);
        }}
        label="Items pages"
      />
    </Card>
  );
}
