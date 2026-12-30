import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Dialog } from "../../components";
import { api } from "../../lib/api";

/** GET /admin/shipping/packed-sizes (spin-hobby-server AdminShippingService). */
interface PackedSizes {
  total: number;
  /** Where the visible products' sizes come from; the three add up to `total`. */
  counts: { product: number; category: number; shop: number };
  /** The products counted in `counts.shop`, by category. */
  usingDefault: { id: string; name: string; category: string | null }[];
}

/** Admin > Settings, under the live courier rates: how many products have a packed size, and which still use only the shop's default. */
export function PackedSizeCounts() {
  const { data } = useQuery({
    queryKey: ["admin", "packed-sizes"],
    queryFn: () => api<PackedSizes>("/admin/shipping/packed-sizes"),
    // sizes are changed on other screens, and staff come back here to see the count go down
    staleTime: 0,
    // the server reads every product for this, so not again each time the window is used
    refetchOnWindowFocus: false,
  });
  const [listing, setListing] = useState(false);
  if (!data) return null; // loading, or an API without the counts yet
  const { total, counts, usingDefault } = data;
  return (
    <>
      <div className="ad-kv">
        <span>Products with their own size</span>
        <b>{counts.product}</b>
      </div>
      <div className="ad-kv">
        <span>With their category's size</span>
        <b>{counts.category}</b>
      </div>
      <div className="ad-kv">
        <span>With only this default</span>
        <b>{counts.shop}</b>
      </div>
      <div className="ad-kv">
        <span className="ad-muted ad-sm">Of {total} products shoppers can see.</span>
        {counts.shop > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setListing(true)}>
            See products without a size
          </Button>
        )}
      </div>
      {listing && (
        <Dialog title={`Products without a packed size · ${counts.shop}`} onClose={() => setListing(false)}>
          <p>
            Couriers price these by the shop's default size. Give their category a size in Categories, or one product its own in Products. A
            category that is not in Categories is only Square's: move its products into one of yours first.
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
      )}
    </>
  );
}
