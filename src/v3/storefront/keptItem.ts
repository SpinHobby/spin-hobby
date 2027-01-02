import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import { addKeptToken, keptTokens } from "../checkout/ownHold";
import { normalizeStatus } from "../format";
import type { Product } from "../types";

/*
 * A found item the shop keeps for the shopper who asked for it (the server's ITEM_HOLDS, orders/item-holds.ts). Their email opens the
 * product at /product/<id>/<name>#kept=<token>. The token is taken out of the address at once and kept for the tab; it goes with every
 * quote and checkout (ownHold.ts withHold), which then sells them the unit that everyone else sees as not available.
 */

/** One item kept for this tab's shopper, as POST /cart/kept returns it. `available` is false once no unit is left (sold at a booth). */
export interface KeptItem {
  productId: string;
  variationId: string;
  until: string;
  available: boolean;
}

/**
 * Keeps the token of a link just opened and takes it out of the address; true when there was one. Called before the first page is drawn,
 * and by the product page when only the address's # changes (useKeptItem).
 */
export function takeKeptLink(): boolean {
  if (!isOn("foundItemHolds")) return false;
  const token = /^#kept=([A-Za-z0-9_-]{43})$/.exec(window.location.hash)?.[1];
  if (!token || !window.location.pathname.startsWith("/product/")) return false;
  addKeptToken(token);
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  return true;
}

/** The product as this shopper can buy it: on sale, with the unit that is kept for them, when one is. */
export function asKept(p: Product, item: KeptItem | undefined): Product {
  if (!item) return p;
  const mine = { ...p };
  delete mine.kept; // the unit kept is their own, so the page never says it is kept for somebody else
  if (!item.available) return mine;
  const s = normalizeStatus(p.status);
  if (s === "pre" || p.status === "closed") return mine;
  return { ...mine, status: s === "out" ? "low" : s, stockCount: (p.stockCount ?? 0) + 1 };
}

/** A product page's product as this tab's shopper sees it, and until when one is kept for them (null when none is). */
export function useKeptItem(p: Product | null): { product: Product | null; until: string | null; asking: boolean } {
  // the emailed link opened in a tab that shows this product already: the page does not load again, only the # changes
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    // the router still has the address with the token: give it the one without (drawn again, this page then asks with the new token)
    if (location.hash && takeKeptLink()) navigate(location.pathname + location.search, { replace: true, state: location.state });
  }, [location, navigate]);
  const tokens = isOn("foundItemHolds") ? keptTokens() : [];
  const kept = useQuery({
    queryKey: ["kept-items", ...tokens],
    enabled: tokens.length > 0,
    queryFn: async () => (await api<{ items: KeptItem[] }>("/cart/kept", { method: "POST", body: JSON.stringify({ tokens }) })).items,
    staleTime: 0,
    // the time can pass, and the unit can be sold at a booth, while the page is open
    refetchInterval: 60_000,
  });
  const item = p ? kept.data?.find((k) => k.productId === p.id && k.variationId === p.variationId) : undefined;
  const product = useMemo(() => p && asKept(p, item), [p, item]);
  return {
    product,
    until: item?.available && product && normalizeStatus(product.status) !== "out" ? item.until : null,
    asking: tokens.length > 0 && kept.isPending && kept.failureCount === 0,
  };
}
