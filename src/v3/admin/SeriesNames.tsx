import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { Banner, Card, EmptyState } from "../../components";
import type { Ctx } from "./Screens";
import { aliasLines, aliasProblem, publicJapaneseName, type SeriesOption } from "./seriesList";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const readSeries = () => api<{ series: SeriesOption[] }>("/admin/series").then((r) => r.series);
const sameNames = (a: string[], b: string[]) => a.length === b.length && a.every((name, i) => name === b[i]);

/**
 * Admin > Series: every series with its product count and its alternate names (Japanese title, other spellings). The first name
 * written in Japanese is public, on the series' page and in Google; the others only help match a product to its series.
 */
export function SeriesNamesScreen({ ctx }: { ctx: Ctx }) {
  const [list, setList] = useState<SeriesOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  const load = useCallback(() => {
    setError(null);
    readSeries()
      .then(setList)
      .catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (list ?? []).filter((s) => !f || [s.name, ...s.aliases].some((name) => name.toLowerCase().includes(f)));
  }, [list, filter]);

  const save = async (s: SeriesOption, text: string) => {
    // saving replaces all of the series' names, so names added elsewhere since this list was read must not be lost
    const fresh = await readSeries();
    const now = fresh.find((x) => x.id === s.id);
    if (!now) throw new Error("This series is no longer in the list.");
    setList(fresh);
    if (!sameNames(now.aliases, s.aliases))
      throw new Error(
        `These names were changed somewhere else. They are now: ${now.aliases.join(", ") || "none"}. Check your list, then save again.`,
      );
    const aliases = aliasLines(text);
    const problem = aliasProblem(aliases, s.id, fresh);
    if (problem) throw new Error(problem);
    // only the alternate names: a sent name would also be written to every product of the series
    await api(`/admin/series/${s.id}`, { method: "PUT", body: JSON.stringify({ aliases }) });
    setList(fresh.map((x) => (x.id === s.id ? { ...x, aliases } : x)));
    ctx.flash(`Names of ${s.name} saved`);
  };

  return (
    <div className="ad-search">
      <p className="ad-muted">
        Other names for each series: its Japanese title and other spellings. <b>The first name written in Japanese is public</b>: shoppers
        see it on the series&apos; page and Google can show it. The others are not shown; they help match products to the series. The shop
        shows a change at once; the page Google reads has it after the next build of the site.
      </p>
      <Card
        title={`Series${list ? ` (${list.length})` : ""}`}
        action={
          <input
            className="sh-input ad-search__filter"
            type="search"
            placeholder="Find a series"
            aria-label="Find a series by any of its names"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        }
        padded
      >
        {error && (
          <Banner tone="error" action={{ label: "Retry", onClick: load }}>
            {error}
          </Banner>
        )}
        {list === null ? (
          !error && <div className="sh-skeleton" style={{ height: 120 }} />
        ) : (
          <>
            {shown.length === 0 && (
              <EmptyState title="No series here">
                {filter ? "No series has that name." : "A series is added when you give one to a product in Products."}
              </EmptyState>
            )}
            {list.map((s) => (
              <SeriesRow key={s.id} s={s} found={shown.includes(s)} onSave={save} />
            ))}
          </>
        )}
      </Card>
    </div>
  );
}

/** One series. A row that is being edited stays on screen when the search does not find it, so unsaved names are not lost. */
function SeriesRow({ s, found, onSave }: { s: SeriesOption; found: boolean; onSave: (s: SeriesOption, text: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const products = `${s.productCount} product${s.productCount === 1 ? "" : "s"}`;
  const shownName = publicJapaneseName(s.name, editing ? aliasLines(text) : s.aliases);

  if (!editing && !found) return null;
  if (!editing)
    return (
      <div className="ad-line ad-search__group">
        <span className="ad-line__main" style={{ whiteSpace: "normal" }}>
          <b>{s.name}</b> <span className="ad-muted ad-sm">{products}</span>
          <span className="ad-search__chips">
            {s.aliases.map((name, i) => (
              <span key={i} className="ad-search__chip">
                {name}
                {name.trim() === shownName && <b> · public</b>}
              </span>
            ))}
            {s.aliases.length === 0 && <span className="ad-muted ad-sm">No other names yet</span>}
          </span>
        </span>
        <button
          type="button"
          className="sh-btn sh-btn--ghost ad-btn-sm"
          aria-label={`Edit the names of ${s.name}`}
          onClick={() => {
            setText(s.aliases.join("\n"));
            setError(null);
            setEditing(true);
          }}
        >
          Edit
        </button>
      </div>
    );

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(s, text);
      setEditing(false);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ad-search__edit">
      <span>
        <b>{s.name}</b> <span className="ad-muted ad-sm">{products}</span>
      </span>
      <label className="ad-search__terms">
        <span className="ad-sm">Other names, one per line. Move a line up to put it first.</span>
        <textarea
          className="sh-input"
          rows={4}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          aria-label={`Other names of ${s.name}`}
        />
        <span className="ad-muted ad-sm">
          {shownName ? `Shoppers and Google see: ${shownName}` : "No Japanese title will be added to the series' page."}
        </span>
      </label>
      {error && (
        <p className="ad-sm ad-search__error" role="alert">
          {error}
        </p>
      )}
      <div className="ad-search__actions">
        <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" disabled={busy} onClick={() => setEditing(false)}>
          Cancel
        </button>
        <button type="button" className="sh-btn ad-btn-sm" disabled={busy} onClick={() => void submit()}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
