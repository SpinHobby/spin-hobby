import { useMutation } from "@tanstack/react-query";
import { Banner, Button, FormRow, SectionLabel, TextField } from "../../components";
import { api } from "../../lib/api";
import { money } from "../format";
import type { PackedSizeForm } from "./packedSize";

/** POST /admin/products/:id/shipping-range (spin-hobby-server AdminShippingService). */
interface Range {
  /** Whether the shop has live courier rates at all; without them every price is the shop's flat one. */
  liveRates: boolean;
  priceCents: number;
  freeShippingThresholdCents: number;
  /** One of the item alone reaches the free-shipping amount. */
  shipsFree: boolean;
  lowCents: number;
  highCents: number;
  /** The cheapest courier to each sample place, or the flat price (`live` false) where no courier answered. */
  destinations: { place: string; live: boolean; carrier: string; service: string; cents: number }[];
}

const span = (low: number, high: number) => (low === high ? money(low) : `${money(low)} to ${money(high)}`);

/**
 * The product drawer's shipping section: the product's own packed size, and what couriers charge to send one, next to its price and the
 * free-shipping amount. The couriers are asked only when the button is pressed, about the product as it was last saved.
 */
export function ProductShipping({
  productId,
  size,
  onChange,
  unsaved,
}: {
  productId: string;
  size: PackedSizeForm;
  onChange: (size: PackedSizeForm) => void;
  /** Something the shipping cost depends on (size, category, price) was changed and not saved yet. */
  unsaved: boolean;
}) {
  const range = useMutation({
    mutationFn: () => api<Range>(`/admin/products/${encodeURIComponent(productId)}/shipping-range`, { method: "POST" }),
  });
  const part = (key: keyof PackedSizeForm) => ({
    inputMode: "numeric" as const,
    value: size[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...size, [key]: e.target.value }),
  });
  return (
    <section className="ad-shipping" aria-label="Shipping">
      <SectionLabel>Packed size</SectionLabel>
      <FormRow>
        <TextField label="Weight" suffix="g" {...part("parcelWeightG")} />
        <TextField label="Length" suffix="cm" {...part("parcelLengthCm")} />
        <TextField label="Width" suffix="cm" {...part("parcelWidthCm")} />
        <TextField label="Height" suffix="cm" {...part("parcelHeightCm")} />
      </FormRow>
      <p className="ad-muted ad-sm">One packed item, for courier rates. Blank: uses its category's size, or the default in Settings.</p>
      <div>
        <Button variant="ghost" size="sm" onClick={() => range.mutate()} loading={range.isPending}>
          Shipping cost
        </Button>
      </div>
      {unsaved && <p className="ad-muted ad-sm">Shipping cost uses the saved size, category and price. Save your changes to price them.</p>}
      {range.error && <Banner tone="error">{range.error.message}</Banner>}
      {range.data && <RangeResult range={range.data} />}
    </section>
  );
}

function RangeResult({ range }: { range: Range }) {
  const { priceCents, freeShippingThresholdCents: threshold, destinations } = range;
  const cost = span(range.lowCents, range.highCents);
  const anyLive = destinations.some((d) => d.live);
  const unanswered = destinations.filter((d) => !d.live).map((d) => d.place);
  return (
    <div className="ad-shipping__range" role="status">
      <div className="ad-kv">
        <span>{anyLive ? "Cheapest courier" : "Flat price"}</span>
        <b>{cost}</b>
      </div>
      <div className="ad-kv">
        <span>Item price</span>
        <span>{money(priceCents)}</span>
      </div>
      {threshold > 0 && (
        <div className="ad-kv">
          <span>Free shipping from</span>
          <span>{money(threshold)}</span>
        </div>
      )}
      {range.shipsFree && (
        <p>
          {anyLive ? (
            <>
              This item alone ships free, so the shop pays the courier: <b>{cost}</b> of its {money(priceCents)} price.
            </>
          ) : (
            "This item alone ships free, so the shop pays the courier. What the courier charges is not known here."
          )}
        </p>
      )}
      {!range.liveRates ? (
        <p>Live courier rates are off, so these are the shop's flat prices from Settings, not what a courier charges.</p>
      ) : !anyLive ? (
        <p>No courier answered, so this is the shop's flat price from Settings. Try again in a few minutes.</p>
      ) : (
        <>
          <ul className="ad-shipping__places">
            {destinations
              .filter((d) => d.live)
              .map((d) => (
                <li key={d.place} className="ad-kv">
                  <span>
                    {d.place}{" "}
                    <span className="ad-muted">
                      {d.carrier} {d.service}
                    </span>
                  </span>
                  <span>{money(d.cents)}</span>
                </li>
              ))}
          </ul>
          {unanswered.length > 0 && <p>No courier price for {unanswered.join(" or ")}: left out of the range.</p>}
          <p className="ad-muted">Full courier prices, before the free-shipping rule.</p>
        </>
      )}
    </div>
  );
}
