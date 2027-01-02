import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { queryOptions, useQueries, type UseQueryResult } from "@tanstack/react-query";
import "../../components/styles/shop.scss";
import "../events/events.scss";
import "./sold.scss";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import { AskToFind } from "../../components/shop/AskToFind";
import { shortName } from "../../components/shop/productName";
import { boothPhotoAlt, useBoothPhotos } from "../organizers/data";
import { photoAlt, productPhoto } from "../photo";
import { useDocumentHead } from "../seo";
import { productPath } from "../storefront/data";
import type { Product } from "../types";

/**
 * Pieces that have sold out, grouped by kind. Most stock is one of a kind, so a sold piece never comes back: this page is
 * where a visitor (or a convention's exhibitor team) sees the whole range the shop carries, not only what is left today.
 * Figures come last on purpose: the other kinds are what people do not expect from us.
 * Each group is one search of the public product list (`status=out,closed`); a group with too few photos is left out.
 */
const GROUPS: { id: string; title: string; query: string }[] = [
  { id: "hololive", title: "Hololive and VTubers", query: "q=hololive" },
  { id: "plushies", title: "Plushies", query: "group=plushies" },
  { id: "keychains", title: "Keychains", query: "q=keychain" },
  { id: "acrylic-stands", title: "Acrylic stands", query: "q=acrylic%20stand" },
  { id: "tapestries", title: "Tapestries", query: "q=tapestry" },
  { id: "uma-musume", title: "Uma Musume", query: "q=umamusume" },
  { id: "kuji", title: "Ichiban Kuji prizes", query: "q=kuji" },
  { id: "figures", title: "Figures", query: "group=figures" },
];
const FIRST = 12; // pieces shown per group before "Show more"
const FEWEST = 3; // a group with fewer photos than this is not worth a heading
const FIRST_BOOTH = 4; // booth photos shown before "Show more": one row on a computer, so the pieces stay near the top

/** The owner's photos of our table at events, the same ones as on the page for event organizers. Nothing at all when there are none. */
function Booth() {
  const [all, setAll] = useState(false);
  const photos = useBoothPhotos();
  if (photos.length === 0) return null;
  const shown = all ? photos : photos.slice(0, FIRST_BOOTH);
  return (
    <section aria-labelledby="sold-booth">
      <h2 id="sold-booth" className="ev-h2">
        Our booth
      </h2>
      <ul className="sold-booth">
        {shown.map((p) => (
          <li key={p.id}>
            <img src={p.imageUrl} alt={boothPhotoAlt(p)} loading="lazy" />
            {(p.caption || p.eventName) && (
              <p>
                {p.caption && <span>{p.caption}</span>}
                {p.eventName && <b>{p.eventName}</b>}
              </p>
            )}
          </li>
        ))}
      </ul>
      {shown.length < photos.length && (
        <button type="button" className="sold-more" onClick={() => setAll(true)}>
          Show {photos.length - shown.length} more
        </button>
      )}
    </section>
  );
}

const groupQuery = (g: (typeof GROUPS)[number]) =>
  queryOptions({
    queryKey: ["products", "sold", g.id],
    queryFn: () => api<{ items: Product[] }>(`/products?status=out,closed&limit=60&${g.query}`),
    staleTime: 5 * 60_000,
  });

function Group({ g, pieces }: { g: (typeof GROUPS)[number]; pieces: UseQueryResult<{ items: Product[] }> }) {
  const [all, setAll] = useState(false);
  const { data, isError, isFetching, refetch } = pieces;
  // a piece without a photo proves nothing, so it is left out
  const items = (data?.items ?? []).filter((p) => p.images.length > 0);
  if (data && items.length < FEWEST) return null;
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <section aria-labelledby={`sold-${g.id}`}>
      <h2 id={`sold-${g.id}`} className="ev-h2">
        {g.title}
      </h2>
      {!data && isError ? (
        <>
          <p role="status">These pieces couldn't be loaded.</p>
          <button
            type="button"
            className="sold-more"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label={`Try again: ${g.title}`}
          >
            {isFetching ? "Loading…" : "Try again"}
          </button>
        </>
      ) : !data ? (
        <ul className="sold-grid" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="sold-item sold-item--wait" />
          ))}
        </ul>
      ) : (
        <ul className="sold-grid">
          {shown.map((p) => (
            <li key={p.id} className="sold-item">
              <Link to={productPath(p)} className="sold-photo">
                <img {...productPhoto(p, p.images[0], 320)} alt={photoAlt(p, p.images[0])} loading="lazy" />
                <span className="sold-tag">Sold</span>
              </Link>
              {p.series && <span className="sold-series">{p.series}</span>}
              {/* the short name under the series, as on every card: the full name starts with the series again */}
              <span className="sold-name" title={p.name}>
                {shortName(p)}
              </span>
              {isOn("soldPageAsk") && <AskToFind product={p} className="sold-ask" />}
            </li>
          ))}
        </ul>
      )}
      {!all && items.length > FIRST && (
        <button type="button" className="sold-more" onClick={() => setAll(true)}>
          Show {items.length - FIRST} more
        </button>
      )}
    </section>
  );
}

export default function Sold() {
  const { pathname } = useLocation();
  const groups = useQueries({ queries: GROUPS.map(groupQuery) });
  // the shop out of reach: said once for the page, not once for each group
  const allFailed = groups.every((q) => q.isError && !q.data);
  const retrying = groups.some((q) => q.isFetching);

  useDocumentHead({
    title: "Sold pieces | Spin Hobby",
    description:
      "Pieces that found a home: Hololive goods, plushies, keychains, acrylic stands, tapestries and figures sold at our convention tables and online.",
    path: pathname,
  });

  return (
    <main className="ev-wrap sold-wrap">
      <a href="/" className="ev-back">
        ← Back to the store
      </a>
      <h1>Sold pieces</h1>
      <p className="ev-lead sold-lead">
        Most of what we bring from Japan is one of a kind. These pieces have found a home, at our convention tables and online. New finds
        arrive for every event: see <Link to="/events">where we will be next</Link> or <a href="/new-arrivals">what just came in</a>.
        {isOn("soldPageAsk") && " Missed one? Ask, and we'll look for another."}
      </p>
      {isOn("soldBoothPhotos") && <Booth />}
      {allFailed ? (
        <section>
          <p role="status">The sold pieces couldn't be loaded.</p>
          <button type="button" className="sold-more" onClick={() => groups.forEach((q) => void q.refetch())} disabled={retrying}>
            {retrying ? "Loading…" : "Try again"}
          </button>
        </section>
      ) : (
        GROUPS.map((g, i) => <Group key={g.id} g={g} pieces={groups[i]} />)
      )}
    </main>
  );
}
