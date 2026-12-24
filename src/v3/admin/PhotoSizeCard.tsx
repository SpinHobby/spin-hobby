import { useState } from "react";
import { api } from "../../lib/api";
import { RadioGroup } from "../../components";
import type { StoreSettings } from "../types";
import { PHOTO_SIZES, UNCHOSEN_SQUARE_SIDE, WEBSITE_ONLY_SIDE } from "./photoSize";
import type { Ctx } from "./Screens";

/** Admin > Settings: the size product photos are kept at. Not shown with a server that has no such setting. Owner only, saved at once. */
export function PhotoSizeCard({ ctx }: { ctx: Ctx }) {
  const [saving, setSaving] = useState(false);
  const saved = ctx.data.settings.photo_max_side;
  if (saved === undefined) return null;

  const choose = async (side: string) => {
    setSaving(true);
    try {
      const res = await api<{ settings: StoreSettings }>("/admin/settings", {
        method: "PUT",
        body: JSON.stringify({ photo_max_side: Number(side) }),
      });
      ctx.setData((d) => ({ ...d, settings: res.settings }));
      ctx.flash("Photo size saved: it is used from the next photo on");
    } catch (e) {
      ctx.flash(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="ad-card ad-pad">
      <div className="ad-h3">Photo size</div>
      {!saved && (
        <p className="ad-muted ad-sm" style={{ margin: 0 }}>
          Not chosen yet: new photos are {WEBSITE_ONLY_SIDE} px, or {UNCHOSEN_SQUARE_SIDE} px when added to a product already in Square.
          Bigger photos need more of the server&apos;s memory, so check how much it has free before choosing.
        </p>
      )}
      <RadioGroup
        label="How big new product photos are kept, on the long side"
        value={saved ? String(saved) : ""}
        onChange={(side) => void choose(side)}
        options={PHOTO_SIZES.map((s) => ({
          value: String(s.side),
          label: `${s.name} (${s.side} px)`,
          description: `${s.cost}.`,
          disabled: !ctx.isOwner || saving,
        }))}
      />
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        A smaller photo is never enlarged, and photos already in the shop stay as they are. One photo can be saved at another size from the
        photo editor. Products kept only in our database have photos of {WEBSITE_ONLY_SIDE} px, because the website shows those as they are.
      </p>
    </section>
  );
}
