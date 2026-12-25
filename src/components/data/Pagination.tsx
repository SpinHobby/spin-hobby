import { prefersReducedMotion } from "../hooks";
import "../styles/components.scss";

/**
 * "Showing 51–100 of 128" with Previous / Next and page numbers, under a long list. `page` starts at 1. The page loads the rows for the
 * page it is given.
 */
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
  label = "Pages",
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  label?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  // the first, the last, and the two either side of this one; gaps become "…"
  const shown = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  // Changing page swaps the list in place with no scroll of its own: without this, the page can stay scrolled down near the
  // pager, past the sticky top bar's blur sampling a now-stale frame of the old list (a backdrop-filter repaint bug).
  // Scrolling to the new page's top avoids that and is the more usual place to land after a page change anyway.
  const go = (p: number) => {
    onPage(p);
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };
  return (
    <nav className="ui-pager" aria-label={label}>
      <span className="ui-muted ui-sm">
        Showing {from}–{to} of {total}
      </span>
      <span className="ui-pager__pages">
        <button type="button" className="sh-chip" onClick={() => go(page - 1)} disabled={page <= 1}>
          ‹ Previous
        </button>
        {shown.map((p, i) => (
          <span key={p} style={{ display: "contents" }}>
            {i > 0 && p - shown[i - 1] > 1 && (
              <span className="ui-muted" aria-hidden>
                …
              </span>
            )}
            <button
              type="button"
              className={`sh-chip ${p === page ? "is-active" : ""}`}
              aria-current={p === page ? "page" : undefined}
              onClick={() => go(p)}
            >
              {p}
            </button>
          </span>
        ))}
        <button type="button" className="sh-chip" onClick={() => go(page + 1)} disabled={page >= pages}>
          Next ›
        </button>
      </span>
    </nav>
  );
}
