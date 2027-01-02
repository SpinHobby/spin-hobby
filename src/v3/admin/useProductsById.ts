import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import type { Product } from "../types";

/** Why a product is not here: still being asked for, the request failed, or the shop answered without it. */
export type MissingProduct = "loading" | "failed" | "gone";
/** The most ids the shop answers at once. */
const GROUP = 60;

/**
 * The products with these ids, whatever their age: the ones in `known`, and the rest asked for from the shop. A failed request is
 * sent again when the ids next change.
 */
export function useProductsById(ids: string[], known: Product[]) {
  const [answers, setAnswers] = useState<Record<string, Product | "failed" | "gone">>({});
  const asked = useRef(new Set<string>());
  const have = useMemo(() => new Set(known.map((p) => p.id)), [known]);
  const key = [...new Set(ids)].filter((id) => !have.has(id)).join(",");
  useEffect(() => {
    const todo = key.split(",").filter((id) => id && !asked.current.has(id));
    for (let i = 0; i < todo.length; i += GROUP) {
      const group = todo.slice(i, i + GROUP);
      const settle = (answerFor: (id: string) => Product | "failed" | "gone") =>
        setAnswers((a) => ({ ...a, ...Object.fromEntries(group.map((id) => [id, answerFor(id)])) }));
      group.forEach((id) => asked.current.add(id));
      api<{ items: Product[] }>(`/products?ids=${encodeURIComponent(group.join(","))}&limit=${GROUP}`)
        .then((r) => {
          const byId = new Map(r.items.map((p) => [p.id, p]));
          settle((id) => byId.get(id) ?? "gone");
        })
        .catch(() => {
          group.forEach((id) => asked.current.delete(id));
          settle(() => "failed");
        });
    }
  }, [key]);

  const products = useMemo(
    () => [...known, ...Object.values(answers).filter((p): p is Product => typeof p === "object" && !have.has(p.id))],
    [known, answers, have],
  );
  const missing = useCallback(
    (id: string): MissingProduct => {
      const a = answers[id];
      return typeof a === "string" ? a : "loading";
    },
    [answers],
  );
  /** Adds one already read, so it need not be asked for. */
  const add = useCallback((p: Product) => {
    asked.current.add(p.id);
    setAnswers((a) => ({ ...a, [p.id]: p }));
  }, []);
  return { products, missing, add };
}
