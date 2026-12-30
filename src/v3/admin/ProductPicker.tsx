import { useEffect, useState } from "react";
import { CheckboxField, SearchInput, SectionLabel, Tag, Toolbar } from "../../components";
import { api } from "../../lib/api";
import { money } from "../format";

/** A product a shopper can see, as /products lists it (only what the picker needs). */
export interface PickedProduct {
  id: string;
  name: string;
  /** What it sells at now: during a live sale, that sale's price. */
  priceCents: number;
  compareAtCents?: number | null;
  status?: string;
  /** Set while a live sale lowers its price (the server's shownPrice). */
  saleEndsAt?: string;
}

/** The price a picker row shows, saying when it is a live sale's rather than the normal one. */
const pickerPrice = (p: PickedProduct) => (p.saleEndsAt ? `${money(p.priceCents)} now, in a live sale` : money(p.priceCents));

/** Hand-picked products: search the shop, tick what to add. `note` says what is special about one here (that a sale leaves it out). */
export function ProductPicker({
  picked,
  onChange,
  disabled = false,
  removeFrom,
  note = () => null,
}: {
  picked: PickedProduct[];
  onChange: (next: PickedProduct[]) => void;
  disabled?: boolean;
  /** What a product is taken out of, for screen readers: "the sale", "the email". */
  removeFrom: string;
  note?: (p: PickedProduct) => string | null;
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
  return (
    <div className="ad-stack">
      <SectionLabel>Products ({picked.length})</SectionLabel>
      {picked.length > 0 ? (
        <div className="ad-tags">
          {picked.map((p) => (
            <Tag key={p.id} onRemove={disabled ? undefined : () => toggle(p)} removeLabel={`Take ${p.name} out of ${removeFrom}`}>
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
