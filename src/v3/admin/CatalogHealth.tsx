import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { money } from "../format";
import {
  Banner,
  Button,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  FilterChips,
  LinkButton,
  SearchInput,
  Skeleton,
  Stats,
  StatusBadge,
  Toolbar,
  type Column,
} from "../../components";
import {
  CATALOG_HEALTH_KEY,
  CONFIDENCE_TEXT,
  PROBLEM_TEXT,
  descriptionText,
  downloadProblemCsv,
  useCatalogHealth,
  type HealthItem,
  type HealthProblem,
  type ProblemKey,
} from "./catalogHealthData";
import type { Ctx } from "./Screens";
import type { Screen } from "./data";

/** Where in the admin a problem is fixed, when not on this screen. */
const FIX_IN: Partial<Record<ProblemKey, Screen>> = {
  noPhoto: "Photos",
  onePhoto: "Photos",
  noDescription: "Descriptions",
  noCategory: "Categories",
  noMenuSection: "Categories",
  noSeries: "Products",
};

/**
 * Admin > Catalog health: what keeps items that are for sale from selling (no photo, no series, a $0 price, a misspelled name...), with
 * the stock value each problem holds back. Series are the shop's own data, so suggested ones can be accepted here in bulk; the rest
 * belongs to Square and is a to-do list with a CSV for whoever does it. Nothing changes without a click and a confirmation.
 */
export function CatalogHealthScreen({ ctx }: { ctx: Ctx }) {
  const health = useCatalogHealth();
  const [key, setKey] = useState<ProblemKey>("noPhoto");
  const h = health.data;
  const problem = h?.problems.find((p) => p.key === key);

  return (
    <>
      <p className="ad-muted ad-sm" style={{ margin: "0 0 12px" }}>
        Everything on sale now or as a pre-order, checked for what holds it back. Stock value is units times price. Start with the largest
        values: each list is sorted that way.
      </p>
      {health.error && (
        <Banner tone="error" action={{ label: "Retry", onClick: () => void health.refetch() }}>
          {errorMessage(health.error)}
        </Banner>
      )}
      {!h ? (
        health.isPending && <Skeleton height={120} />
      ) : (
        <>
          <p style={{ margin: "0 0 10px" }}>
            <b>{h.products}</b> items for sale · <b>{h.units}</b> units · <b>{money(h.valueCents)}</b> of stock
          </p>
          <Stats
            items={h.problems.map((p) => ({
              label: PROBLEM_TEXT[p.key].label,
              value: p.count,
              note: p.count ? `${money(p.valueCents)} · ${p.units} units` : "All clear",
              onClick: () => setKey(p.key),
            }))}
          />
          <div style={{ margin: "14px 0 10px" }}>
            <FilterChips
              label="Problem"
              options={h.problems.map((p) => ({ key: p.key, label: PROBLEM_TEXT[p.key].label, count: p.count }))}
              value={key}
              onChange={setKey}
            />
          </div>
          {problem && <ProblemCard key={problem.key} problem={problem} ctx={ctx} />}
        </>
      )}
    </>
  );
}

function ProblemCard({ problem, ctx }: { problem: HealthProblem; ctx: Ctx }) {
  const [q, setQ] = useState("");
  const [ticked, setTicked] = useState<Set<string | number>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const text = PROBLEM_TEXT[problem.key];
  const fixIn = FIX_IN[problem.key];
  const isSeries = problem.key === "noSeries";

  const rows = useMemo(() => {
    const words = q.trim().toLowerCase();
    if (!words) return problem.items;
    return problem.items.filter((i) => `${i.name} ${i.category ?? ""} ${i.nameSays ?? ""}`.toLowerCase().includes(words));
  }, [problem.items, q]);
  const suggestable = useMemo(() => new Set(problem.items.filter((i) => i.suggestion).map((i) => i.id)), [problem.items]);
  const chosen = problem.items.filter((i) => ticked.has(i.id) && i.suggestion);
  const sureOnes = rows.filter((i) => i.suggestion?.confidence === "exact").map((i) => i.id);

  return (
    <Card
      title={`${text.label} · ${problem.count}`}
      padded
      action={
        problem.count > 0 && (
          <Button variant="ghost" size="sm" onClick={() => downloadProblemCsv(problem)}>
            Download CSV
          </Button>
        )
      }
    >
      <p className="ad-muted ad-sm" style={{ margin: "0 0 10px" }}>
        <StatusBadge tone={problem.owner === "shop" ? "info" : "neutral"}>
          {problem.owner === "shop" ? "Shop data" : "Owned by Square"}
        </StatusBadge>{" "}
        {text.why} {fixIn && problem.count > 0 && <LinkButton onClick={() => ctx.go(fixIn)}>Open {fixIn}</LinkButton>}
      </p>
      {problem.count > 0 && (
        <Toolbar>
          <SearchInput value={q} onChange={setQ} label={`Search ${text.label.toLowerCase()}`} placeholder="Search names" />
          {isSeries && (
            <>
              <LinkButton onClick={() => setTicked(new Set(sureOnes))}>Tick the sure ones ({sureOnes.length})</LinkButton>
              {ticked.size > 0 && <LinkButton onClick={() => setTicked(new Set())}>Clear ticks</LinkButton>}
              <Button disabled={!chosen.length} onClick={() => setConfirming(true)}>
                Accept {chosen.length || ""} series
              </Button>
            </>
          )}
        </Toolbar>
      )}
      <DataTable
        label={text.label}
        columns={columnsFor(problem.key)}
        rows={rows}
        rowKey={(r) => r.id}
        minWidth={680}
        {...(isSeries
          ? {
              selection: ticked,
              // only products with a suggestion can be ticked: the others need a series typed in Products
              onSelectionChange: (next: Set<string | number>) => setTicked(new Set([...next].filter((id) => suggestable.has(String(id))))),
            }
          : {})}
        empty={
          problem.count === 0 ? (
            <EmptyState title="All clear">Nothing for sale has this problem.</EmptyState>
          ) : (
            <EmptyState>No item matches “{q}”.</EmptyState>
          )
        }
      />
      {confirming && (
        <AcceptSeries
          items={chosen}
          ctx={ctx}
          onClose={() => setConfirming(false)}
          onDone={() => {
            setConfirming(false);
            setTicked(new Set());
          }}
        />
      )}
    </Card>
  );
}

const nameColumn: Column<HealthItem> = {
  key: "name",
  header: "Product",
  width: "minmax(220px, 3fr)",
  render: (r) => (
    <span>
      {r.name}
      <br />
      <span className="ad-muted ad-sm">{r.category ?? "No category"}</span>
    </span>
  ),
};
const numberColumns: Column<HealthItem>[] = [
  { key: "units", header: "Units", width: "60px", align: "right", render: (r) => r.units },
  { key: "price", header: "Price", width: "80px", align: "right", render: (r) => money(r.priceCents) },
  { key: "value", header: "Value", width: "90px", align: "right", render: (r) => money(r.valueCents) },
];

function columnsFor(key: ProblemKey): Column<HealthItem>[] {
  if (key === "noSeries")
    return [
      nameColumn,
      {
        key: "says",
        header: "Name says",
        width: "minmax(110px, 1fr)",
        render: (r) => r.nameSays ?? <span className="ad-muted">Nothing</span>,
      },
      {
        key: "suggestion",
        header: "Suggested series",
        width: "minmax(150px, 1.4fr)",
        render: (r) =>
          r.suggestion ? (
            <span title={CONFIDENCE_TEXT[r.suggestion.confidence].hint}>
              {r.suggestion.name}{" "}
              <StatusBadge tone={CONFIDENCE_TEXT[r.suggestion.confidence].tone}>
                {CONFIDENCE_TEXT[r.suggestion.confidence].label}
              </StatusBadge>
            </span>
          ) : (
            <span className="ad-muted">None fits</span>
          ),
      },
      ...numberColumns,
    ];
  if (key === "misspelling")
    return [
      nameColumn,
      {
        key: "fix",
        header: "Probably meant",
        width: "minmax(160px, 1.5fr)",
        render: (r) => (
          <span>
            {(r.misspellings ?? []).map((m) => (
              <span key={`${m.field}-${m.word}`} style={{ display: "block" }}>
                {m.word} → <b>{m.suggestion}</b> <span className="ad-muted ad-sm">({m.field})</span>
              </span>
            ))}
          </span>
        ),
      },
      ...numberColumns,
    ];
  if (key === "noDescription")
    return [
      nameColumn,
      { key: "why", header: "Description", width: "100px", render: (r) => descriptionText(r.descriptionIssue) },
      ...numberColumns,
    ];
  return [nameColumn, ...numberColumns];
}

/** Shows exactly which product gets which series, then saves them; the answer says how many changed and why any were skipped. */
function AcceptSeries({ items, ctx, onClose, onDone }: { items: HealthItem[]; ctx: Ctx; onClose: () => void; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ changed: { id: string }[]; skipped: { id: string; reason: string }[] }>("/admin/catalog-health/series", {
        method: "POST",
        body: JSON.stringify({ items: items.map((i) => ({ id: i.id, series: i.suggestion!.name })) }),
      });
      const skipped = r.skipped.length ? ` ${r.skipped.length} skipped: ${r.skipped[0].reason}` : "";
      ctx.flash(`Series saved on ${r.changed.length} product${r.changed.length === 1 ? "" : "s"}.${skipped}`);
      await queryClient.invalidateQueries({ queryKey: CATALOG_HEALTH_KEY });
      onDone();
    } catch (e) {
      setError(errorMessage(e) ?? "Couldn't save the series");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`Accept ${items.length} series`}
      onClose={onClose}
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy}>
            Save {items.length} series
          </Button>
        </>
      }
    >
      <p className="ad-sm" style={{ marginTop: 0 }}>
        These products get the series shown. Only the series changes, and only on products that still have none. It can be changed back in
        Products.
      </p>
      {error && <Banner tone="error">{error}</Banner>}
      {items.map((i) => (
        <div key={i.id} className="ad-line">
          <span className="ad-line__main">{i.name}</span>
          <span className="ad-sm">
            → <b>{i.suggestion!.name}</b>{" "}
            <StatusBadge tone={CONFIDENCE_TEXT[i.suggestion!.confidence].tone}>
              {CONFIDENCE_TEXT[i.suggestion!.confidence].label}
            </StatusBadge>
          </span>
        </div>
      ))}
    </Dialog>
  );
}
