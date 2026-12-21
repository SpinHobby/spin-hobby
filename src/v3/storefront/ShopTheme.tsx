import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { loadStoreConfig } from "../storeConfig";
import {
  DEFAULT_THEME,
  isUsableTheme,
  PREVIEW_KEY,
  readSeenTheme,
  readStored,
  SEEN_KEY,
  themeName,
  writeStored,
  type ThemeId,
} from "./themes";
import "./shopTheme.scss";

const FONT_ID = "clover-display-font";
const session = () => window.sessionStorage;
const local = () => window.localStorage;

/**
 * Puts the shop's theme on the page (<html data-shop-theme>) on every shopper page, never in Admin. ?theme=<id> previews another
 * theme in this tab (Admin > Homepage > Theme > Preview) with a small "Stop previewing" pill; ?theme=off ends it.
 */
export function ShopTheme() {
  const location = useLocation();
  const navigate = useNavigate();
  const [saved, setSaved] = useState<ThemeId>(() => readSeenTheme(local) ?? DEFAULT_THEME);
  const [preview, setPreview] = useState<ThemeId | null>(() => readStored(session, PREVIEW_KEY));

  useEffect(() => {
    loadStoreConfig().then((c) => {
      const t = isUsableTheme(c?.theme) ? c.theme : DEFAULT_THEME;
      setSaved(t);
      writeStored(local, SEEN_KEY, t);
    });
  }, []);

  // ?theme=sakura starts a preview, ?theme=off ends it; the parameter is then taken out of the address
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const asked = params.get("theme");
    if (asked === null) return;
    const next = isUsableTheme(asked) ? asked : null;
    setPreview(next);
    writeStored(session, PREVIEW_KEY, next);
    params.delete("theme");
    const rest = params.toString();
    navigate({ pathname: location.pathname, search: rest ? `?${rest}` : "", hash: location.hash }, { replace: true });
  }, [location.search, location.pathname, location.hash, navigate]);

  const inAdmin = /^\/(admin|ui-kit)(\/|$)/.test(location.pathname);
  const shown = preview ?? saved;
  useEffect(() => {
    const html = document.documentElement;
    // on every shop page, Classic included: its dark colours on the shop are not the Admin's (themes.scss)
    if (inAdmin) delete html.dataset.shopTheme;
    else html.dataset.shopTheme = shown;
  }, [inAdmin, shown]);

  // Clover brings its own heading font, only while it is shown on a shop page
  useEffect(() => {
    if (shown !== "clover" || inAdmin) return;
    // say early where the font comes from, so it is on its way before the stylesheet is read
    const early = ["https://fonts.googleapis.com", "https://fonts.gstatic.com"].map((href) => {
      const hint = document.createElement("link");
      hint.rel = "preconnect";
      hint.href = href;
      if (href.includes("gstatic")) hint.crossOrigin = "";
      document.head.appendChild(hint);
      return hint;
    });
    const link = document.createElement("link");
    link.id = FONT_ID;
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600..800&display=swap";
    document.head.appendChild(link);
    return () => {
      link.remove();
      early.forEach((hint) => hint.remove());
    };
  }, [shown, inAdmin]);

  // The browser bar takes Clover's green (bright) or deep night (dark). One extra tag first in <head> wins over the two in index.html
  // and goes away with the theme. The colour is read from the --bar token, so none is written here.
  useEffect(() => {
    if (shown !== "clover" || inAdmin) return;
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.dataset.clover = "";
    document.head.prepend(meta);
    // --bar is set on the shop's root: until that is on the page there is no colour yet, and a tag with none is left empty
    const paint = () => {
      const root = document.querySelector(".sh");
      const bar = root ? getComputedStyle(root).getPropertyValue("--bar").trim() : "";
      if (bar) meta.content = bar;
      return !!bar;
    };
    paint();
    const later = requestAnimationFrame(paint);
    const watch = new MutationObserver(paint); // the sun/moon button flips data-theme
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-shop-theme"] });
    // the shop's root may arrive a moment after this runs (a page still loading): look again as the page fills, until it is there
    const arrival = new MutationObserver(() => {
      if (paint()) arrival.disconnect();
    });
    arrival.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(later);
      watch.disconnect();
      arrival.disconnect();
      meta.remove();
    };
  }, [shown, inAdmin]);

  if (!preview || inAdmin) return null;
  return (
    <div className="sh shop-theme-pill" role="status">
      Previewing <b>{themeName(preview)}</b>
      <button
        type="button"
        onClick={() => {
          setPreview(null);
          writeStored(session, PREVIEW_KEY, null);
        }}
      >
        Stop previewing
      </button>
    </div>
  );
}
