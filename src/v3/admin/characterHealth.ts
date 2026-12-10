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

/** Spellings already used on products, for the Character box's suggestion list. A failure just means no suggestions. */
export function useCharacterSuggestions() {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    api<CharacterHealth>("/admin/character-health")
      .then((r) => live && setList(r.characterSuggestions ?? []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return list;
}
