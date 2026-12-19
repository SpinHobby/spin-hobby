import { loadStoreConfig, type StoreConfig } from "../storeConfig";
import { prefetchStorefront } from "./data";
import { startFilters } from "./startFilters";

/**
 * Asks for the store settings and, on a storefront page, the page's own data, all at once (data.ts prefetchStorefront). The storefront
 * is only drawn once the settings have answered (App.tsx), and it used to ask for its data only then: one round trip later. Asking
 * twice is harmless: a read already on its way or freshly answered is not asked for again.
 */
export function startStorefrontReads(): Promise<StoreConfig | null> {
  const config = loadStoreConfig();
  const { pathname, search } = window.location;
  if (!pathname.startsWith("/checkout")) prefetchStorefront(pathname, search, startFilters());
  return config;
}

/** The pages most visitors land on, which can start their reads before React has drawn anything (index.tsx). */
export const isLandingPage = (pathname: string) => pathname === "/" || pathname.startsWith("/product/");
