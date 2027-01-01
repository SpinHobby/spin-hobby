import { Fragment, useMemo, useState, type ReactNode } from "react";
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
  barcodeIssueText,
  descriptionText,
  downloadProblemCsv,
  guessField,
  knownProblems,
  leftOutText,
  thinText,
  useCatalogHealth,
  type AnyProblemKey,
  type GoogleHealth,
  type HealthItem,
  type HealthProblem,
} from "./catalogHealthData";
import { productShortcut } from "./catalog";
import { isOn } from "../../features";
import type { Ctx } from "./Screens";
import type { Screen } from "./data";

/** A count with a comma between thousands, like the money beside it. */
const num = (n: number) => n.toLocaleString("en-CA");

/** The screens of the admin where a problem is fixed, when not on this screen. */
const FIX_IN: Partial<Record<AnyProblemKey, Screen[]>> = {
  noPhoto: ["Photos"],
  onePhoto: ["Photos"],
  noDescription: ["Descriptions"],
  noCategory: ["Categories"],
  noMenuSection: ["Categories"],
  noSeries: ["Products"],
  valuableThin: ["Photos", "Descriptions"],
  noBarcode: ["Products"],
  badBarcode: ["Products"],
  noMaker: ["Products"],
  conditionGuess: ["Products"],
};

/**
 * Admin > Catalog health: what keeps items that are for sale from selling (no photo, no series, a $0 price, a misspelled name...), with
 * the stock value each problem holds back. Series are the shop's own data, so suggested ones can be accepted here in bulk; the rest
 * belongs to Square and is a to-do list with a CSV for whoever does it. Nothing changes without a click and a confirmation.
 */
export function CatalogHealthScreen({ ctx }: { ctx: Ctx }) {
  const health = useCatalogHealth();
  const [key, setKey] = useState<AnyProblemKey>("noPhoto");
  const h = health.data;
  const problems = knownProblems(h?.problems);
  const googleProblems = knownProblems(h?.google?.problems);
  const problem = [...problems, ...googleProblems].find((p) => p.key === key);

  return (
    <>
      <p className="ad-muted ad-sm" style={{ margin: "0 0 12px" }}>
        Everything on sale now or as a pre-order, checked for what holds it back. Stock value is units times price (a pre-order counts as at
        least one unit). Start with the largest values: each list is sorted that way.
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
            <b>{num(h.products)}</b> items for sale · <b>{num(h.units)}</b> units · <b>{money(h.valueCents)}</b> of stock
          </p>
          <ProblemGroup title="Cannot be sold or found" problems={problems} value={key} onChange={setKey} />
          {h.google && (
            <ProblemGroup title="Google Shopping" problems={googleProblems} value={key} onChange={setKey}>
              <GoogleLine google={h.google} forSale={h.products} />
            </ProblemGroup>
          )}
          {problem && <ProblemCard key={problem.key} problem={problem} ctx={ctx} />}
        </>
      )}
    </>
  );
}

/** One group of problems: a number for each, and chips to choose which list shows below. */
function ProblemGroup({
  title,
  problems,
  value,
  onChange,
  children,
}: {
  title: string;
  problems: HealthProblem[];
  value: AnyProblemKey;
  onChange: (key: AnyProblemKey) => void;
  children?: ReactNode;
}) {
  return (
    <section aria-label={title} style={{ margin: "0 0 18px" }}>
      <h2 style={{ fontSize: 16, margin: "0 0 8px" }}>{title}</h2>
      {children}
      <Stats
        items={problems.map((p) => ({
          label: PROBLEM_TEXT[p.key].label,
          value: num(p.count),
          // a $0 price holds no stock value by definition, so that card says how many units cannot be bought instead
          note: !p.count
            ? "All clear"
            : p.key === "zeroPrice"
              ? `${num(p.units)} units held back`
              : `${money(p.valueCents)} · ${num(p.units)} units`,
          onClick: () => onChange(p.key),
        }))}
      />
      <div style={{ margin: "14px 0 10px" }}>
        <FilterChips
          label={`Problem: ${title}`}
          options={problems.map((p) => ({ key: p.key, label: PROBLEM_TEXT[p.key].label, count: p.count }))}
          value={value}
          onChange={onChange}
        />
      </div>
    </section>
  );
}

/** How many for-sale items reach Google Shopping, how many do not and why, and how many go without a barcode. */
function GoogleLine({ google, forSale }: { google: GoogleHealth; forSale: number }) {
  return (
    <p style={{ margin: "0 0 10px" }}>
      <b>{num(google.reach)}</b> of {num(forSale)} items for sale reach Google Shopping. {leftOutText(google)}{" "}
      <b>{num(google.withoutBarcode)}</b> of those that reach it {google.withoutBarcode === 1 ? "goes" : "go"} without a usable barcode
      (none, or one that is not valid).
    </p>
  );
}

function ProblemCard({ problem, ctx }: { problem: HealthProblem; ctx: Ctx }) {
  const [q, setQ] = useState("");
  const [ticked, setTicked] = useState<Set<string | number>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const text = PROBLEM_TEXT[problem.key];
  const fixIn = FIX_IN[problem.key] ?? [];
  const isSeries = problem.key === "noSeries";

  const rows = useMemo(() => {
    const words = q.trim().toLowerCase();
    if (!words) return problem.items;
    return problem.items.filter((i) => `${i.name} ${i.category ?? ""} ${i.nameSays ?? ""}`.toLowerCase().includes(words));
  }, [problem.items, q]);
  // For series, only rows with a suggestion can be ticked, so they get their own table; the rest need a series typed in Products.
  const withSuggestion = isSeries ? rows.filter((i) => i.suggestion) : rows;
  const withoutSuggestion = isSeries ? rows.filter((i) => !i.suggestion) : [];
  const chosen = problem.items.filter((i) => ticked.has(i.id) && i.suggestion);
  const sureOnes = withSuggestion.filter((i) => i.suggestion?.confidence === "exact").map((i) => i.id);
  const addedHere = problem.owner === "square" && problem.items.some((i) => i.source === "manual");
  const columns = columnsFor(problem.key, problem.owner, (id) => ctx.go("Products", { productFilter: productShortcut(id) }));
  const noMatch = <EmptyState>No item matches “{q}”.</EmptyState>;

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
        {text.why}{" "}
        {problem.key === "conditionGuess" &&
          !isOn("productCondition") &&
          "The condition fields are not switched on here yet, so this list is for later. "}
        {addedHere && "Items marked “Added in the admin” are not in Square: fix those in Products. "}
        {problem.count > 0 &&
          fixIn.map((screen) => (
            <Fragment key={screen}>
              <LinkButton onClick={() => ctx.go(screen)}>Open {screen}</LinkButton>{" "}
            </Fragment>
          ))}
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
      {isSeries && problem.count > 0 && <p className="ad-sm ad-muted">Has a suggested series · {withSuggestion.length}</p>}
      <DataTable
        label={isSeries ? "No series, with a suggested series" : text.label}
        columns={columns}
        rows={withSuggestion}
        rowKey={(r) => r.id}
        minWidth={680}
        {...(isSeries ? { selection: ticked, onSelectionChange: setTicked } : {})}
        empty={
          problem.count === 0 ? (
            <EmptyState title="All clear">Nothing for sale has this problem.</EmptyState>
          ) : isSeries && !q.trim() ? (
            <EmptyState>No series in the list fits these names: type them in Products.</EmptyState>
          ) : (
            noMatch
          )
        }
      />
      {isSeries && problem.count > 0 && (
        <>
          <p className="ad-sm ad-muted">Needs a series typed in Products · {withoutSuggestion.length}</p>
          <DataTable
            label="No series, nothing suggested"
            columns={columns}
            rows={withoutSuggestion}
            rowKey={(r) => r.id}
            minWidth={680}
            empty={q.trim() ? noMatch : <EmptyState>Every item here has a suggestion above.</EmptyState>}
          />
        </>
      )}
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

/** The product, which opens its details in Products, and its category; on a Square-owned problem, an item added in the admin says so, since it is fixed in Products. */
const nameColumn = (owner: HealthProblem["owner"], open: (id: string) => void): Column<HealthItem> => ({
  key: "name",
  header: "Product",
  width: "minmax(220px, 3fr)",
  render: (r) => (
    <span>
      <LinkButton onClick={() => open(r.id)}>{r.name}</LinkButton>
      <br />
      <span className="ad-muted ad-sm">
        {r.category ?? "No category"}
        {owner === "square" && r.source === "manual" && " · Added in the admin"}
      </span>
    </span>
  ),
});
const numberColumns: Column<HealthItem>[] = [
  { key: "units", header: "Units", width: "60px", align: "right", render: (r) => r.units },
  { key: "price", header: "Price", width: "80px", align: "right", render: (r) => money(r.priceCents) },
  { key: "value", header: "Value", width: "90px", align: "right", render: (r) => money(r.valueCents) },
];

function columnsFor(key: AnyProblemKey, owner: HealthProblem["owner"], open: (id: string) => void): Column<HealthItem>[] {
  const name = nameColumn(owner, open);
  if (key === "noSeries")
    return [
      name,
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
      name,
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
      name,
      { key: "why", header: "Description", width: "100px", render: (r) => descriptionText(r.descriptionIssue) },
      ...numberColumns,
    ];
  if (key === "badBarcode")
    return [
      name,
      {
        key: "barcode",
        header: "Barcode",
        width: "minmax(170px, 1.2fr)",
        render: (r) => (
          <span>
            {r.barcode}
            <br />
            <span className="ad-muted ad-sm">{barcodeIssueText(r.barcodeIssue)}</span>
          </span>
        ),
      },
      ...numberColumns,
    ];
  if (key === "valuableThin")
    return [name, { key: "thin", header: "Has only", width: "minmax(170px, 1.2fr)", render: thinText }, ...numberColumns];
  if (key === "conditionGuess")
    return [
      name,
      {
        key: "guess",
        header: "Google is told",
        width: "minmax(170px, 1.2fr)",
        render: (r) =>
          r.conditionGuess && (
            <span>
              {r.conditionGuess.label}
              <br />
              <span className="ad-muted ad-sm">
                It says “{r.conditionGuess.matched}”. To set: {guessField(r).toLowerCase()}
              </span>
            </span>
          ),
      },
      ...numberColumns,
    ];
  return [name, ...numberColumns];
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
        // the whole name, wrapped, so similar names can be told apart before saving
        <div key={i.id} className="ad-line" style={{ flexWrap: "wrap" }}>
          <span style={{ flex: "1 1 220px", minWidth: 0 }}>{i.name}</span>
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
