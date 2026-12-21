import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";

/** One character as GET /admin/character-health lists it. */
export interface CharacterRow {
  name: string;
  key: string;
  series: string | null;
  inStock: number;
  total: number;
  /** An in-stock piece's first photo has a hand-set face point. */
  hasFacePoint: boolean;
  /** Only present when the same character is stored under more than one spelling. */
  spellings?: string[];
}

export interface CharacterHealth {
  success: true;
  totalBuyable: number;
  withCharacter: number;
  withSeries: number;
  characters: CharacterRow[];
  charactersReady: number;
  addedPerWeek: Array<{ weekStart: string; count: number; largestSameMinuteBatch: number }>;
  characterSuggestions: string[];
}

/** How many characters need two or more pieces in stock and a face point before the faces row is worth building. */
export const FACES_NEEDED = 8;

/** Loads the character counts once, and again when `reload` is called. */
export function useCharacterHealth() {
  const [data, setData] = useState<CharacterHealth | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    setLoading(true);
    api<CharacterHealth>("/admin/character-health")
      .then((r) => {
        setData(r);
        setError("");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load the character data"))
      .finally(() => setLoading(false));
  }, []);
  useEffect(reload, [reload]);
  return { data, error, loading, reload };
}

// One answer shared by every product drawer for a few minutes: the report scans the whole catalog, and only its suggestion list is used here.
const SUGGESTIONS_FRESH_MS = 5 * 60_000;
let suggestionsCache: { at: number; pending: Promise<string[]> } | null = null;

function loadCharacterSuggestions() {
  if (!suggestionsCache || Date.now() - suggestionsCache.at > SUGGESTIONS_FRESH_MS) {
    const entry = {
      at: Date.now(),
      pending: api<CharacterHealth>("/admin/character-health").then((r) => r.characterSuggestions ?? []),
    };
    // a failed load is not kept, so the next drawer tries again
    entry.pending.catch(() => {
      if (suggestionsCache === entry) suggestionsCache = null;
    });
    suggestionsCache = entry;
  }
  return suggestionsCache.pending;
}

/** Spellings already used on products, for the Character box's suggestion list. A failure just means no suggestions. */
export function useCharacterSuggestions() {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    loadCharacterSuggestions()
      .then((names) => live && setList(names))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return list;
}
