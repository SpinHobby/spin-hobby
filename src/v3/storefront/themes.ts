import { isOn } from "../../features";

/**
 * The storefront looks the owner picks in Admin > Homepage > Theme. Colours live in src/components/styles/themes.scss; the server
 * keeps the same ids (src/modules/admin/settings/themes.ts) and refuses others.
 */
export const THEMES = [
  { id: "classic", name: "Classic", description: "Navy and gold, the Spin Hobby look." },
  { id: "water-glass", name: "Water Glass", description: "Frosted see-through panels over cool aqua water light." },
  { id: "sakura", name: "Sakura", description: "Soft cherry-blossom pinks with deep rose." },
  { id: "matcha", name: "Matcha", description: "Calm green tea and warm cream." },
  { id: "manga", name: "Manga", description: "Black ink, halftone dots and comic-panel outlines." },
  {
    id: "clover",
    name: "Clover",
    description: "Logo green on warm paper, with a white mat behind every photo. Gold only on the buttons that ask for the sale.",
  },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export const DEFAULT_THEME: ThemeId = "classic";
export const isThemeId = (value: unknown): value is ThemeId => THEMES.some((t) => t.id === value);
/** Whether a theme can be used on this copy of the site: Clover only where its feature is on (src/features.ts). */
export const isUsableTheme = (value: unknown): value is ThemeId => isThemeId(value) && (value !== "clover" || isOn("cloverTheme"));
/** The themes Admin offers and the shop accepts here. */
export const usableThemes = () => THEMES.filter((t) => isUsableTheme(t.id));
export const themeName = (id: string) => THEMES.find((t) => t.id === id)?.name ?? "Classic";

/** The theme last seen on this device, so a return visit doesn't flash the classic colours first. Not "spinhobby-theme": that key holds
 *  the shopper's bright or dark choice (useTheme in src/components/hooks.ts, index.html), and each would overwrite the other. */
export const SEEN_KEY = "spinhobby-shop-theme";
/** A theme being tried with ?theme=<id> (Admin's "Preview"), for this tab only, until "Stop previewing". */
export const PREVIEW_KEY = "spinhobby-theme-preview";

/** The key the theme was kept under before it had its own (it shared "spinhobby-theme" with the bright or dark choice). */
const OLD_SEEN_KEY = "spinhobby-theme";

/** The theme this device saw last: under the new key, or else under the old one (which is left in place: it still holds bright or dark). */
export function readSeenTheme(storage: () => Storage): ThemeId | null {
  const now = readStored(storage, SEEN_KEY);
  if (now) return now;
  const old = readStored(storage, OLD_SEEN_KEY);
  if (old) writeStored(storage, SEEN_KEY, old);
  return old;
}

export function readStored(storage: () => Storage, key: string): ThemeId | null {
  try {
    const v = storage().getItem(key);
    return isUsableTheme(v) ? v : null;
  } catch {
    return null;
  }
}

export function writeStored(storage: () => Storage, key: string, value: ThemeId | null) {
  try {
    if (value) storage().setItem(key, value);
    else storage().removeItem(key);
  } catch {
    /* private window: nothing kept */
  }
}
