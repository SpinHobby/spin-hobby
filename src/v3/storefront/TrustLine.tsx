import { storeFormat } from "../format";

/**
 * The owner's promise about damage in the post, one sentence, shown after the other trust facts. Empty until the owner supplies the
 * wording: nothing is shown (and nothing is promised) while it is empty.
 */
export const DAMAGE_PROMISE = "";

/** "2–3 business days" or, when both ends are the same, "3 business days". */
function handlingBusinessDays() {
  const { handlingDaysMin: a, handlingDaysMax: b } = storeFormat;
  return a === b ? `${a} business day${a === 1 ? "" : "s"}` : `${a} to ${b} business days`;
}

/**
 * One quiet line under the buy buttons on a product page: what the shop stands behind, in plain words. Pre-orders ship when the item
 * arrives, so they say that instead of the handling days.
 */
export function TrustLine({ preorder = false }: { preorder?: boolean }) {
  const parts = [
    "100% authentic",
    preorder ? "Ships from Calgary on release" : `Ships in ${handlingBusinessDays()} from Calgary`,
    ...(DAMAGE_PROMISE ? [DAMAGE_PROMISE] : []),
  ];
  return <p className="sf-trustline">{parts.join(" · ")}</p>;
}
