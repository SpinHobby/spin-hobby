import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { Button, Card, EmptyState } from "../../components";
import type { ToastInput } from "../../components/hooks";
import { money } from "../format";
import { EMPTY_FILTERS, FRONT_PAGE_SLOTS, useCatalog, type CatalogFilters, type Sort } from "./catalog";

const FEATURED: CatalogFilters = { ...EMPTY_FILTERS, featured: true };
const HOME_ORDER: Sort = { key: "front", dir: "asc" };
/** The most products one saved order may hold. */
const ALL = 200;

/**
 * Admin > Homepage > Featured products: every featured product in its home page order, moved with the arrows. The saved order is the
 * whole list, so the arrows are only there when every featured product is on screen.
 */
export function FeaturedCard({ flash }: { flash: (m: ToastInput) => void }) {
  const { data, loading, error, refresh } = useCatalog(FEATURED, HOME_ORDER, 0, ALL);
  // the order just asked for, shown until the list has been read again
  const [moved, setMoved] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setMoved(null), [data]);

  const items = data?.items ?? [];
  const shown = moved ? moved.flatMap((id) => items.find((p) => p.id === id) ?? []) : items;
  const complete = !!data && items.length === data.total;
  const busy = saving || loading || !!error;

  const move = async (i: number, direction: -1 | 1) => {
    const ids = shown.map((p) => p.id);
    [ids[i], ids[i + direction]] = [ids[i + direction], ids[i]];
    setMoved(ids);
    setSaving(true);
    try {
      await api("/admin/products/front-page-order", { method: "PUT", body: JSON.stringify({ ids }) });
    } catch (e) {
      setMoved(null);
      flash(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSaving(false);
      refresh(); // also after a refusal: the list on screen may no longer be the shop's
    }
  };

  return (
    <Card
      title={
        <>
          Featured products{" "}
          <span className="ad-muted" style={{ fontWeight: 600, fontSize: 13 }}>
            · toggle in Products
          </span>
        </>
      }
    >
      {error && (
        <p className="ad-muted ad-sm" role="alert" style={{ padding: "10px 18px", margin: 0 }}>
          The featured products could not load.{" "}
          <Button variant="ghost" size="sm" onClick={refresh}>
            Try again
          </Button>
        </p>
      )}
      {!data && !error && (
        <p className="ad-muted ad-sm" style={{ padding: "10px 18px", margin: 0 }}>
          Loading…
        </p>
      )}
      {data && data.total === 0 && <EmptyState>No featured products. Switch on “Featured” in Products.</EmptyState>}
      {shown.map((p, i) => (
        <div key={p.id} className="ad-line">
          {complete && (
            <span className="ad-slide__order ad-slide__order--row">
              <button type="button" onClick={() => void move(i, -1)} disabled={busy || i === 0} aria-label={`Move ${p.name} up`}>
                ▲
              </button>
              <button
                type="button"
                onClick={() => void move(i, 1)}
                disabled={busy || i === shown.length - 1}
                aria-label={`Move ${p.name} down`}
              >
                ▼
              </button>
            </span>
          )}
          <span
            className="ad-muted"
            style={{ fontWeight: 800, width: 18 }}
            title={i < FRONT_PAGE_SLOTS ? undefined : `The homepage only shows the first ${FRONT_PAGE_SLOTS}`}
          >
            {i + 1}
          </span>
          <span className="ad-line__main">
            {p.name}
            {/* it keeps its place in the order, but shoppers can't see it */}
            {p.frontPage === null && <span className="ad-muted ad-sm"> Not shown to shoppers</span>}
          </span>
          <span className="ad-strong">{money(p.priceCents)}</span>
        </div>
      ))}
      <div className="ad-muted ad-sm" style={{ padding: "10px 18px" }}>
        {data && !complete && <b>Not every featured product is listed here, so arrange them in Products with the Featured filter. </b>}
        The first {FRONT_PAGE_SLOTS} shoppers can see appear on the homepage in this order, and all of them come first when shoppers browse
        the catalog. Arrange them in Products with the Featured filter, or here.
      </div>
    </Card>
  );
}
