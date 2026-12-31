import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { inUse, watchInUse } from "./inUse";

/** A connected computer as the shop last heard from it, and what it can do right now. */
export interface GleamshelfComputer {
  id: string;
  label: string;
  lastSeen: string | null;
  online: boolean;
  /** Titles, descriptions and drafts: needs the vision model and web search. */
  canCreateListings: boolean;
  /** The clean product photo model is set up on it. */
  canCleanPhotos?: boolean;
  /** Why it can do less than everything, in its own words. */
  note?: string | null;
  working: number;
}

const LOOK_EVERY_MS = 60_000;

/** Asks which computers are connected. An API from before that question had its own route answers it along with every recent job. */
const askComputers = async (): Promise<GleamshelfComputer[]> => {
  const ask = (path: string) => api<{ workers: GleamshelfComputer[] }>(path).then((r) => r.workers);
  try {
    return await ask("/admin/listing-jobs/workers");
  } catch (e) {
    if ((e as { status?: number }).status !== 404) throw e;
    return ask("/admin/listing-jobs");
  }
};

/**
 * The shop's Gleamshelf computers, asked again once a minute while shown in the window being used, and when that window is used again.
 * Null until the first answer.
 */
export function useGleamshelfComputers(): GleamshelfComputer[] | null {
  const [computers, setComputers] = useState<GleamshelfComputer[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      askComputers()
        .then((now) => live && setComputers(now))
        .catch(() => live && setComputers((c) => c ?? []));
    void load();
    const timer = window.setInterval(() => inUse() && void load(), LOOK_EVERY_MS);
    const unwatch = watchInUse((using) => using && void load());
    return () => {
      live = false;
      window.clearInterval(timer);
      unwatch();
    };
  }, []);
  return computers;
}
