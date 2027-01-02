import { useCallback, useEffect, useRef } from "react";

/** The product list as it stands, for the sentence that says it. */
export interface ResultsNews {
  /** The words searched for ("" when it is not a search). */
  query: string;
  wishOnly: boolean;
  total: number;
  closeMatches?: boolean;
  /** The list could not be loaded. */
  failed: boolean;
  /** With nothing to buy in the list: how many pieces of it have sold. */
  sold?: number;
  /** How many items the wishlist holds, also those the shop no longer has. */
  saved?: number;
}

/** What a screen-reader user hears when a list they asked for is there: the same facts as the heading and the empty states show. */
export function resultsSentence({ query, wishOnly, total, closeMatches, failed, sold = 0, saved = 0 }: ResultsNews): string {
  if (failed) return `We couldn't load ${wishOnly ? "your wishlist" : "the shop"} right now.`;
  const items = `${total} ${total === 1 ? "item" : "items"}.`;
  if (wishOnly && total) return `Wishlist: ${items}`;
  if (wishOnly) return saved ? "Your saved items are no longer in the shop." : "Your wishlist is empty.";
  if (!total && sold) return sold === 1 ? "This piece has sold." : `All ${sold} pieces here have sold.`;
  const q = query.trim();
  if (!q) return total ? items : "Nothing matches these filters.";
  if (!total) return `No results for ${q}.`;
  if (closeMatches) return `Nothing matched ${q} exactly. ${total} close ${total === 1 ? "match" : "matches"}.`;
  return `${total} ${total === 1 ? "result" : "results"} for ${q}.`;
}

/**
 * The pause before speaking, so that two quick ticks are said once. It does not wait for the new page's title (RouteAnnouncer): a search
 * made from a product page says its result first and the title after, because the search page has no h1 and RouteAnnouncer waits for one.
 */
const PAUSE_MS = 300;
/** A press that has not changed the list's question by now was for what is already shown. */
const NO_CHANGE_MS = 500;

/**
 * Says a list once it is there, and only when the shopper asked for it: call the returned function in the press that changes the search,
 * the filters, the sort or the wishlist view (with `true` when the same list is asked for again after a failure). Anything else that
 * changes the list (the first load, a page change, Back, a quiet refresh, "Show more") says nothing.
 *
 * `question` names what is listed (filters, wishlist view), not what came back. A list seen before never turns `loading` on, so a new
 * question is known by this name, not by the loading state.
 */
export function useResultsNews({
  question,
  loading,
  hidden,
  news,
  say,
}: {
  question: string;
  loading: boolean;
  /** No list on screen (a product page). */
  hidden: boolean;
  news: ResultsNews;
  say: (text: string) => void;
}) {
  /** The list asked for: `from` is the question at the press, `to` the one it led to (null until the page follows the press). */
  const asked = useRef<{ from: string; to: string | null } | null>(null);
  const now = useRef({ question, news });
  useEffect(() => {
    now.current = { question, news };
  });

  useEffect(() => {
    const ask = asked.current;
    if (!ask) return;
    if (ask.to === null) {
      if (question === ask.from) return; // still the list from before the press
      ask.to = question;
    }
    if (hidden || question !== ask.to) {
      asked.current = null; // the shopper went on to something else
      return;
    }
    if (loading) return;
    const timer = window.setTimeout(() => {
      asked.current = null;
      say(resultsSentence(now.current.news));
    }, PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [question, loading, hidden, say]);

  const giveUp = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(giveUp.current), []);
  return useCallback((again = false) => {
    const from = now.current.question;
    const ask = { from, to: again ? from : null };
    asked.current = ask;
    window.clearTimeout(giveUp.current);
    giveUp.current = window.setTimeout(() => {
      if (asked.current === ask && ask.to === null) asked.current = null;
    }, NO_CHANGE_MS);
  }, []);
}
