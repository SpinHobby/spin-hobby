/**
 * The answer to a stock change that was made from an older count than the shop's (the API's 409 STOCK_CHANGED: nothing was saved): the count
 * as it is now, null when stock is not tracked. Null for any other error.
 */
export function changedStock(error: unknown): { stockCount: number | null } | null {
  const payload = (error as { payload?: { code?: string; stockCount?: number | null } } | null)?.payload;
  return payload?.code === "STOCK_CHANGED" ? { stockCount: payload.stockCount ?? null } : null;
}

/** A name for one addition to a product's stock, so the server can tell a second try of it from a new one. */
export const newAdditionKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `add-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
