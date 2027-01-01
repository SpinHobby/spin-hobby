/**
 * The answer to a stock change that was made from an older count than the shop's (the API's 409 STOCK_CHANGED: nothing was saved): the count
 * as it is now, null when stock is not tracked. Null for any other error.
 */
export function changedStock(error: unknown): { stockCount: number | null } | null {
  const payload = (error as { payload?: { code?: string; stockCount?: number | null } } | null)?.payload;
  return payload?.code === "STOCK_CHANGED" ? { stockCount: payload.stockCount ?? null } : null;
}
