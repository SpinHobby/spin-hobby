import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../components";
import { api } from "../../lib/api";
import type { PackedSize, PackedSizes } from "./packedSize";
import { PackedSizeFill } from "./PackedSizeFill";

/** Admin > Settings, under the live courier rates: how many products have a packed size, and a list to fill in the rest. */
export function PackedSizeCounts({ onCategorySized }: { onCategorySized?: (categoryId: string, size: PackedSize) => void }) {
  const { data, refetch } = useQuery({
    queryKey: ["admin", "packed-sizes"],
    queryFn: () => api<PackedSizes>("/admin/shipping/packed-sizes"),
    // sizes are changed on other screens, and staff come back here to see the count go down
    staleTime: 0,
    // the server reads every product for this, so not again each time the window is used
    refetchOnWindowFocus: false,
  });
  const [listing, setListing] = useState(false);
  if (!data) return null; // loading, or an API without the counts yet
  const { total, counts } = data;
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
            Fill in missing sizes
          </Button>
        )}
      </div>
      {listing && (
        <PackedSizeFill
          data={data}
          refresh={async () => (await refetch({ throwOnError: true })).data!}
          onCategorySized={onCategorySized}
          onClose={() => setListing(false)}
        />
      )}
    </>
  );
}
