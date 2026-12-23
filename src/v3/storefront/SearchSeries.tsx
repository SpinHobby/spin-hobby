import type { MouseEvent } from "react";
import type { SeriesMatch } from "../types";
import { resized } from "../photo";

/** The address of a search narrowed to one series: the same words, plus ?series=<slug>. Back returns to the wide search. */
function searchSeriesPath(query: string, slug: string | null) {
  // written as the search box writes it (encodeURIComponent), so the wide search's address is the very same one
  const q = `/?q=${encodeURIComponent(query.trim())}`;
  return slug ? `${q}&series=${encodeURIComponent(slug)}` : q;
}

/** A plain click is handled by the shop without a page load; a click with a key held (new tab, new window) is left to the browser. */
function handled(e: MouseEvent<HTMLAnchorElement>, onOpen: (path: string) => void, path: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  onOpen(path);
}

/**
 * "Which series?" under the search results' heading: one choice per series the results fall in ("miku" is Hatsune Miku in Vocaloid and
 * Miku Nakano in The Quintessential Quintuplets), with the character's name when the search named one, a small photo and how many
 * items. The server sends the list (seriesMatches) only for a search's first page with two or more series. Each choice is a link that
 * keeps the search words and adds the series, so Back returns to the wide search. Once narrowed, a short line says so, with a link back
 * to every series.
 */
export function SearchSeries({
  query,
  matches,
  narrowed,
  onOpen,
}: {
  query: string;
  /** The series to choose from (only while the search is not narrowed yet). */
  matches?: SeriesMatch[];
  /** The series the search is narrowed to, by name, if it is. */
  narrowed: string | null;
  onOpen: (path: string) => void;
}) {
  if (narrowed) {
    const wide = searchSeriesPath(query, null);
    return (
      <p className="sf-series-pick__narrowed">
        Only <b>{narrowed}</b>.{" "}
        <a href={wide} onClick={(e) => handled(e, onOpen, wide)}>
          Show every series
        </a>
      </p>
    );
  }
  if (!matches || matches.length < 2) return null;
  return (
    <nav className="sf-series-pick" aria-labelledby="sf-series-pick-title">
      <h3 id="sf-series-pick-title" className="sf-series-pick__title">
        Which series?
      </h3>
      <ul className="sf-series-pick__list">
        {matches.map((m) => {
          const path = searchSeriesPath(query, m.slug);
          return (
            <li key={m.slug}>
              <a className="sf-series-pick__choice" href={path} title={m.name} onClick={(e) => handled(e, onOpen, path)}>
                {m.image ? (
                  <img className="sf-series-pick__img" src={resized(m.image, 112)} alt="" loading="lazy" />
                ) : (
                  <span className="sf-series-pick__img" aria-hidden="true" />
                )}
                <span className="sf-series-pick__text">
                  {m.character ? (
                    <>
                      <b>{m.character}</b>
                      <span>{m.name}</span>
                    </>
                  ) : (
                    <b>{m.name}</b>
                  )}
                  <small>
                    {m.count} item{m.count === 1 ? "" : "s"}
                  </small>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
