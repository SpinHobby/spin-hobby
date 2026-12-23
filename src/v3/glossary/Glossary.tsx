import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import "./glossary.scss";
import { Banner, Button, SearchInput, Skeleton } from "../../components";
import { announce } from "../../components/hooks";
import { useDocumentHead } from "../seo";
import { fetchGlossary, type GlossaryTerm } from "./glossaryApi";
import { LETTERS, firstByLetter, glossaryHref, searchTerms, slugFromHash, termSlug } from "./glossarySearch";

/** How long the term an address points at stays highlighted, and how long "Copied" shows. */
const HIGHLIGHT_MS = 2500;
const COPIED_MS = 2000;

/** /glossary: words collectors meet on product pages, read from the API. ?q= searches them, #prize-figure opens one. */
export default function Glossary() {
  const { pathname } = useLocation();
  // null while loading; an error message if the request failed.
  const [terms, setTerms] = useState<GlossaryTerm[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useDocumentHead({
    title: "Collector's Glossary | Spin Hobby",
    description: "What Nendoroid, scale figure, prize figure, blind box and other anime collecting words mean.",
    path: pathname,
  });

  const load = useCallback(() => {
    setError(null);
    setTerms(null);
    fetchGlossary()
      .then(setTerms)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "The glossary could not be loaded."));
  }, []);

  useEffect(load, [load]);

  return (
    <main className="gl-wrap">
      <Link to="/" className="gl-back">
        ← Back to the store
      </Link>
      <h1>Collector&apos;s glossary</h1>
      <p className="gl-lead">New to anime figures? Here is what the words on our product pages mean.</p>

      {error ? (
        <Banner tone="error" action={{ label: "Try again", onClick: load }}>
          {error}
        </Banner>
      ) : terms === null ? (
        <div className="gl-list" aria-busy>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={56} />
          ))}
        </div>
      ) : terms.length === 0 ? (
        <p className="gl-note">No terms yet. Check back soon.</p>
      ) : (
        <TermList terms={terms} />
      )}
    </main>
  );
}

/** The search box, the A–Z bar and the terms that match. */
function TermList({ terms }: { terms: GlossaryTerm[] }) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const [params, setParams] = useSearchParams();
  const searchBox = useRef<HTMLDivElement>(null);

  // The box keeps its own text, so typing never waits for the address. Typing replaces the address; any other change of address
  // (Back, a link to /glossary) sets the box.
  const [text, setText] = useState(params.get("q") ?? "");
  const [seen, setSeen] = useState(location.key);
  if (seen !== location.key) {
    setSeen(location.key);
    if (navigationType !== "REPLACE") setText(params.get("q") ?? "");
  }
  const search = (value: string) => {
    setText(value);
    setParams(
      (now) => {
        if (value.trim()) now.set("q", value.trim());
        else now.delete("q");
        return now;
      },
      { replace: true },
    );
  };
  const clear = () => {
    search("");
    searchBox.current?.querySelector("input")?.focus();
  };

  // An address with a term in it: scroll there, light it up for a moment, and let the keyboard go on from there.
  useEffect(() => {
    const slug = slugFromHash(location.hash);
    const entry = slug ? document.getElementById(slug) : null;
    if (!entry?.classList.contains("gl-item")) return;
    entry.scrollIntoView({ block: "start" });
    entry.focus({ preventScroll: true });
    entry.classList.add("is-target");
    const timer = window.setTimeout(() => entry.classList.remove("is-target"), HIGHLIGHT_MS);
    return () => {
      window.clearTimeout(timer);
      entry.classList.remove("is-target");
    };
  }, [location.key, location.hash]);

  const found = searchTerms(terms, text);
  const letters = firstByLetter(found);

  return (
    <>
      <div className="gl-search" ref={searchBox}>
        <SearchInput label="Search the glossary" placeholder="Search terms and meanings" value={text} onChange={search} />
      </div>
      <nav className="gl-letters" aria-label="Jump to a letter">
        {LETTERS.map((letter) => {
          const first = letters.get(letter);
          return first ? (
            <Link key={letter} to={{ search: location.search, hash: termSlug(first.term) }} aria-label={`${letter}, ${first.term}`}>
              {letter}
            </Link>
          ) : (
            <span key={letter} aria-hidden>
              {letter}
            </span>
          );
        })}
      </nav>
      {/* always in the page, so a screen reader hears the line when it appears */}
      <div role="status">{found.length === 0 && <p className="gl-note">No term matches “{text.trim()}”</p>}</div>
      {found.length === 0 ? (
        <Button variant="ghost" size="sm" onClick={clear}>
          Clear search
        </Button>
      ) : (
        <dl className="gl-list">
          {found.map((t) => (
            <div key={t.id} id={termSlug(t.term)} className="gl-item" tabIndex={-1}>
              <dt>
                <span>{t.term}</span>
                <CopyLink term={t.term} />
              </dt>
              <dd>{t.meaning}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

/** Copies the full address of one term, and says whether it worked. */
function CopyLink({ term }: { term: string }) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(null), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [result]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + glossaryHref(term));
      setResult("copied");
      announce(`Link to ${term} copied`);
    } catch {
      setResult("failed");
      announce(`The link to ${term} could not be copied`);
    }
  };

  return (
    <Button variant="ghost" size="sm" onClick={copy}>
      {result === "copied" ? "Copied" : result === "failed" ? "Couldn't copy" : "Copy link"}
      <span className="sh-visually-hidden"> ({term})</span>
    </Button>
  );
}
