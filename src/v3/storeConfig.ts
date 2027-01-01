import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { joinTest } from "../lib/experiments";
import { queryClient } from "../lib/query";
import { priceParts, storeFormat } from "./format";
import { setProductBackgrounds, setShopBackground } from "./photo";
import type { StorefrontLayout } from "./storefront/layout";

export interface StoreConfig {
  /** `test`: a local copy of the shop with no payment keys; checkout completes with a test payment, no money involved. */
  provider: "paypal" | "square" | "test";
  paypalClientId: string | null;
  paypalEnv: "live" | "sandbox";
  squareApplicationId: string | null;
  squareLocationId: string | null;
  squareEnv: "production" | "sandbox";
  shippingStandardCents: number;
  shippingExpressCents: number;
  freeShippingThresholdCents: number;
  handlingDaysMin: number;
  handlingDaysMax: number;
  fxCadUsd: number;
  maintenanceMode: boolean;
  maintenanceMessage: string | null;
  /** The Shop playlist button's YouTube playlist (null: no button). */
  musicPlaylistId?: string | null;
  /** The shop background behind every transparent product photo (null: plain white). */
  productBackground?: { id: string; url: string } | null;
  /** The storefront layout (Admin > Homepage > Page layout), always complete. */
  layout?: StorefrontLayout;
  /** The storefront's look (Admin > Homepage > Theme); see storefront/themes.ts. */
  theme?: string;
  /** Local pickup in Calgary: the owner's instructions while the server offers it, else null (older servers send nothing). */
  pickupInstructions?: string | null;
}

/** One saved answer for the whole site (src/lib/query.ts); asked again when it is older than five minutes. */
const storeConfigQuery = {
  queryKey: ["store-config"] as const,
  staleTime: 5 * 60_000,
  queryFn: async (): Promise<StoreConfig> => {
    // with the settings: which products show on a background of their own (a failure only means they show on the shop background)
    const [c, own] = await Promise.all([
      api<StoreConfig & { success: true }>("/checkout/config"),
      api<{ items: Record<string, string | null>; boxArt?: string[] }>("/product-photos/backgrounds").catch(() => null),
    ]);
    // no product on its box art, or an older API that does not say which: there is nothing to compare, so the test does not run
    if (own?.boxArt?.length) joinTest("box_art");
    setProductBackgrounds(own?.items ?? {}, own?.boxArt);
    Object.assign(storeFormat, {
      fxCadUsd: Number(c.fxCadUsd) || storeFormat.fxCadUsd,
      handlingDaysMin: c.handlingDaysMin ?? storeFormat.handlingDaysMin,
      handlingDaysMax: c.handlingDaysMax ?? storeFormat.handlingDaysMax,
      freeShippingThresholdCents: c.freeShippingThresholdCents ?? storeFormat.freeShippingThresholdCents,
      shippingStandardCents: c.shippingStandardCents ?? storeFormat.shippingStandardCents,
      paypal: c.provider === "paypal" && !!c.paypalClientId,
    });
    setShopBackground(c.productBackground?.url ?? null);
    return c;
  },
};

/** Loads the public store settings and applies them to shared formatting (`null`: they could not be read). */
export function loadStoreConfig(): Promise<StoreConfig | null> {
  return queryClient.fetchQuery(storeConfigQuery).catch(() => null);
}

/** The store settings: `undefined` while loading, `null` when they could not be read. */
export function useStoreConfigState(): StoreConfig | null | undefined {
  const q = useQuery(storeConfigQuery);
  return q.data ?? (q.isError ? null : undefined);
}

/** Re-renders once settings arrive so money/status copy pick them up (`null` until then). */
export function useStoreConfig() {
  return useStoreConfigState() ?? null;
}

/** An amount of 0 (Admin > Settings) means that the shop offers no free shipping, as the server reads it: no page may promise it then. */
export const offersFreeShipping = () => storeFormat.freeShippingThresholdCents > 0;

export function freeShippingLabel() {
  const { amount, code } = priceParts(storeFormat.freeShippingThresholdCents);
  return `${amount.replace(/\.00$/, "")} ${code}`;
}
