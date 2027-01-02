import { useEffect, useState } from "react";
import { api } from "../../lib/api";

/**
 * Searches the whole shop as staff type: from two characters, a quarter of a second after the last key, with answers to older text
 * ignored. `more` is the rest of the query ("limit=8"). `found` keeps the last answer until the next one comes: null before the first
 * and while there is too little text. `failed` says the last request did not work, `searching` that an answer is still on its way.
 */
export function useProductSearch<T extends { id: string }>(text: string, more: string) {
  const q = text.trim();
  const path = q.length < 2 ? null : `/products?q=${encodeURIComponent(q)}&${more}`;
  const [answer, setAnswer] = useState<{ path: string; found: T[] | null; failed: boolean } | null>(null);
  useEffect(() => {
    if (!path) return setAnswer(null);
    let stale = false;
    const t = setTimeout(() => {
      api<{ items: T[] }>(path)
        .then((r) => !stale && setAnswer({ path, found: r.items, failed: false }))
        .catch(() => !stale && setAnswer({ path, found: null, failed: true }));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [path]);
  return {
    found: path ? (answer?.found ?? null) : null,
    failed: !!path && !!answer?.failed,
    searching: !!path && answer?.path !== path,
  };
}
