import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useLocation } from "react-router-dom";
import "./organizers.scss";
import { Dialog } from "../../components/overlays/Dialog";
import { shortName } from "../../components/shop/productName";
import { eventDateLabel } from "../events/dates";
import { useEvents } from "../events/useEvents";
import { DISCORD_URL, INSTAGRAM_URL, SUPPORT_EMAIL } from "../links";
import { MASCOTS } from "../mascots";
import { monthLabel } from "../format";
import { photoAlt, productPhoto } from "../photo";
import { useDocumentHead } from "../seo";
import { productPath } from "../storefront/data";
import { sectionPath } from "../storefront/landing";
import {
  boothPhotoAlt,
  useBoothPhotos,
  useHomeFacts,
  useRange,
  useSoldPieces,
  yearEvents,
  type BoothPhoto,
  type OrgEvent,
  type RangeTile,
} from "./data";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

/**
 * /organizers: the page to link on convention exhibitor forms. In under a minute an organizer should see that the shop is real and
 * licensed, sells more than one kind of thing, has been to many events, and how to write to us. Every number and picture comes from
 * the shop's own data (events list, home page, categories, products, the owner's booth photos); a part with no data is left out.
 */

const n = (value: number) => value.toLocaleString("en-CA");

function Fact({ value, one, many }: { value: number; one: string; many: string }) {
  return (
    <div className="org-fact">
      <dt>{n(value)}</dt>
      <dd>{value === 1 ? one : many}</dd>
    </div>
  );
}

function Tile({ tile, index }: { tile: RangeTile; index: number }) {
  return (
    <li className="org-tile" style={{ "--i": index } as CSSProperties}>
      <Link to={tile.path} className="org-tile__link">
        <span className="org-tile__photos" data-n={tile.items.length}>
          {tile.items.map((p, i) => (
            <span key={p.id}>
              <img {...productPhoto(p, p.images[0], i === 0 ? 480 : 240)} alt="" loading="lazy" />
            </span>
          ))}
        </span>
        <span className="org-tile__name">{tile.name}</span>
        {tile.subtypes.length > 0 && <span className="org-tile__sub">{tile.subtypes.slice(0, 5).join(", ")}</span>}
        <span className="org-tile__count">{n(tile.total)} in stock or open to pre-order</span>
      </Link>
    </li>
  );
}

function Booth({ photos }: { photos: BoothPhoto[] }) {
  const [open, setOpen] = useState<BoothPhoto | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const close = () => {
    setOpen(null);
    // back to the picture that was opened, so keyboard users do not lose their place
    window.setTimeout(() => opener.current?.focus(), 0);
  };
  return (
    <section className="org-sec" aria-labelledby="org-booth">
      <div className="org-in">
        <h2 id="org-booth" className="org-h2">
          Our booth
        </h2>
        <p className="org-sub">Our table at events.</p>
        <ul className="org-booth">
          {photos.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="org-booth__btn"
                onClick={(e) => {
                  opener.current = e.currentTarget;
                  setOpen(p);
                }}
                aria-label={`View larger photo: ${p.caption ?? p.eventName ?? "our booth"}`}
              >
                <img src={p.imageUrl} alt={boothPhotoAlt(p)} loading="lazy" />
              </button>
              {(p.caption || p.eventName) && (
                <p className="org-booth__cap">
                  {p.caption && <span>{p.caption}</span>}
                  {p.eventName && <b>{p.eventName}</b>}
                </p>
              )}
            </li>
          ))}
        </ul>
      </div>
      {open && (
        <Dialog title={open.eventName ?? "Our booth"} size="lg" onClose={close}>
          <img className="org-booth__big" src={open.imageUrl} alt={boothPhotoAlt(open)} />
          {open.caption && <p className="org-booth__cap">{open.caption}</p>}
        </Dialog>
      )}
    </section>
  );
}

function EventItem({ e }: { e: OrgEvent }) {
  const month = Number(e.start.slice(5, 7)) - 1;
  return (
    <li className="org-ev">
      <span className="org-ev__block" aria-hidden="true">
        <i>{MONTH_SHORT[month]}</i>
        <b>{Number(e.start.slice(8, 10))}</b>
      </span>
      <span className="org-ev__text">
        <span className="org-ev__date">
          {eventDateLabel(e.start, e.end)}
          {e.tag && <span className="org-next">{e.tag === "next" ? "Next" : "Upcoming"}</span>}
        </span>
        <b className="org-ev__name">{e.name}</b>
        <span className="org-ev__place">{[e.venue, e.city].filter(Boolean).join(", ")}</span>
      </span>
    </li>
  );
}

/** The next event still to come, as a larger card at the top of the events section. */
function NextEvent({ e }: { e: OrgEvent }) {
  const month = Number(e.start.slice(5, 7)) - 1;
  return (
    <div className="org-nextcard">
      <span className="org-nextcard__block" aria-hidden="true">
        <i>{MONTH_SHORT[month]}</i>
        <b>{Number(e.start.slice(8, 10))}</b>
      </span>
      <div className="org-nextcard__text">
        <p className="org-nextcard__tag">Next event</p>
        <h3 className="org-nextcard__name">{e.name}</h3>
        <p className="org-nextcard__when">{eventDateLabel(e.start, e.end)}</p>
        <p className="org-nextcard__place">{[e.venue, e.city].filter(Boolean).join(", ")}</p>
      </div>
    </div>
  );
}

function CopyEmail() {
  const [state, setState] = useState<"" | "done" | "failed">("");
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setState("done");
    } catch {
      setState("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState(""), 2500);
  };
  return (
    <>
      <button type="button" className="org-btn org-btn--soft" onClick={copy} aria-label="Copy email address">
        Copy
      </button>
      <span className="org-status" role="status">
        {state === "done" ? "Copied" : state === "failed" ? "Could not copy. The address is above." : ""}
      </span>
    </>
  );
}

export default function Organizers() {
  const { pathname } = useLocation();
  useDocumentHead({
    title: "For event organizers | Spin Hobby",
    description:
      "Spin Hobby is a Calgary shop for authentic, officially licensed anime goods. See our range by product type, the events we have attended and how to reach us.",
    path: pathname,
  });
  const { events, waiting } = useEvents({ wait: true });
  const year = yearEvents(events);
  const { tiles, loading, sold: soldCount } = useRange();
  const { buyable, preorders } = useHomeFacts();
  const sold = useSoldPieces();
  const booth = useBoothPhotos();
  const mailto = `mailto:${SUPPORT_EMAIL}?subject=Vendor%20application`;
  const typesReady = !loading && tiles.length > 0;
  const nextEvent = year ? [...year.months.flatMap((m) => m.events), ...year.later].find((e) => e.tag === "next") : undefined;

  return (
    <main className="org">
      <header className="org-band">
        <div className="org-in org-band__in">
          <div className="org-band__text">
            <p className="org-eyebrow">For event organizers</p>
            <h1 className="org-h1">
              Spin Hobby, a vendor for <em>your event</em>
            </h1>
            <p className="org-lead">
              We are a shop in Calgary, Alberta. Since 2022 we have brought authentic, officially licensed figures, plushies, trading cards,
              acrylic stands, keychains and more to conventions across Western Canada. <b>Authentic only. No bootlegs, ever.</b>
            </p>
            <p className="org-actions">
              <a className="org-btn org-btn--cta" href={mailto}>
                Write to us
              </a>
              {tiles.length > 0 && (
                <a className="org-btn org-btn--soft" href="#org-range">
                  See the range
                </a>
              )}
            </p>
          </div>
          {(loading || tiles.length > 0) && (
            <ul className="org-strip" aria-label="Some of what we sell" aria-hidden={loading || undefined}>
              {loading
                ? [0, 1, 2, 3].map((i) => <li key={i} className="org-strip__wait" />)
                : tiles.slice(0, 4).map((t) => (
                    <li key={t.id}>
                      <span className="org-strip__photo">
                        <img
                          {...productPhoto(t.items[0], t.items[0].images[0], 480)}
                          alt={photoAlt(t.items[0], t.items[0].images[0])}
                          loading="lazy"
                        />
                      </span>
                      <span className="org-strip__name">{t.name}</span>
                    </li>
                  ))}
            </ul>
          )}
          <div className={`org-band__stats ${waiting ? "ev-wait" : ""}`}>
            <dl className="org-facts">
              {year && year.done.events > 0 && (
                <Fact value={year.done.events} one={`event attended in ${year.year}`} many={`events attended in ${year.year}`} />
              )}
              {soldCount !== null && <Fact value={soldCount} one="piece sold so far" many="pieces sold so far" />}
              {buyable !== null && <Fact value={buyable} one="piece in stock today" many="pieces in stock today" />}
              {typesReady && <Fact value={tiles.length} one="product type" many="product types" />}
            </dl>
            {year && year.cities.length > 0 && (
              <div className="org-cities">
                <p>
                  {year.done.cities} {year.done.cities === 1 ? "city" : "cities"} in {year.done.provinces}{" "}
                  {year.done.provinces === 1 ? "province" : "provinces"}, {year.year}
                </p>
                <ul>
                  {year.cities.map((c) => (
                    <li key={c.name}>
                      {c.count} {c.name}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </header>

      <section className="org-sec org-sec--tight" aria-labelledby="org-rule">
        <div className="org-in">
          <div className="org-rule">
            <h2 id="org-rule" className="org-h2">
              Authentic only
            </h2>
            <ul>
              <li>Officially licensed figures, plushies, cards and goods</li>
              <li>No bootlegs, ever</li>
              <li>Damaged or wrong piece? Email us within 14 days of delivery</li>
            </ul>
            <img className="org-rule__mascot" src={MASCOTS.chibi} alt="" width={200} height={236} loading="lazy" />
          </div>
        </div>
      </section>

      {(loading || tiles.length > 0) && (
        <section className="org-sec" id="org-range" aria-labelledby="org-range-h">
          <div className="org-in">
            <h2 id="org-range-h" className="org-h2">
              The range
            </h2>
            <p className="org-sub">We sell more than figures. These are our product types, with photos of items in the shop now.</p>
            <ul className="org-tiles" aria-hidden={loading || undefined}>
              {loading
                ? [0, 1, 2].map((i) => <li key={i} className="org-tile org-tile--wait" />)
                : tiles.map((t, i) => <Tile key={t.id} tile={t} index={i} />)}
            </ul>
          </div>
        </section>
      )}

      {booth.length > 0 && <Booth photos={booth} />}

      {year && (
        <section className={`org-sec org-sec--tint ${waiting ? "ev-wait" : ""}`} aria-labelledby="org-events">
          <div className="org-in">
            <h2 id="org-events" className="org-h2">
              Where we have been
            </h2>
            <p className="org-sub">
              Our {year.year} events, by month. Events still to come are marked.{" "}
              <Link className="org-link" to="/events">
                See the events page
              </Link>
            </p>
            {nextEvent && <NextEvent e={nextEvent} />}
            <div className="org-months">
              {year.months.map((m) => {
                const events = m.events.filter((e) => e !== nextEvent);
                return (
                  events.length > 0 && (
                    <div key={m.month} className="org-month">
                      <h3>{MONTH_NAMES[m.month]}</h3>
                      <ul>
                        {events.map((e) => (
                          <EventItem key={e.name + e.start} e={e} />
                        ))}
                      </ul>
                    </div>
                  )
                );
              })}
              {year.later.filter((e) => e !== nextEvent).length > 0 && (
                <div className="org-month">
                  <h3>Coming up</h3>
                  <ul>
                    {year.later
                      .filter((e) => e !== nextEvent)
                      .map((e) => (
                        <EventItem key={e.name + e.start} e={e} />
                      ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {sold.length > 0 && (
        <section className="org-sec" aria-labelledby="org-sold">
          <div className="org-in">
            <h2 id="org-sold" className="org-h2">
              Sold pieces
            </h2>
            <p className="org-sub">Real pieces from the shop that have sold, taken from our different product types.</p>
            <ul className="org-sold">
              {sold.map((p) => (
                <li key={p.id}>
                  <Link to={productPath(p)} className="org-sold__photo" aria-label={`${shortName(p)} (sold)`}>
                    <img {...productPhoto(p, p.images[0], 320)} alt="" loading="lazy" />
                    <span className="org-sold__tag">Sold</span>
                  </Link>
                  <span className="org-sold__name" title={p.name}>
                    {shortName(p)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="org-more">
              <Link className="org-link" to="/sold">
                See all sold pieces
              </Link>
            </p>
          </div>
        </section>
      )}

      {preorders.length > 0 && (
        <section className="org-sec org-sec--tint" aria-labelledby="org-next">
          <div className="org-in">
            <h2 id="org-next" className="org-h2">
              Open pre-orders
            </h2>
            <p className="org-sub">Pre-orders you can place now. The month is when we expect each one.</p>
            <ul className="org-pre">
              {preorders.map((p) => (
                <li key={p.id}>
                  <Link to={productPath(p)} className="org-pre__photo" aria-label={`${shortName(p)}, due ${monthLabel(p.releaseMonth)}`}>
                    <img {...productPhoto(p, p.images[0], 320)} alt="" loading="lazy" />
                  </Link>
                  <span className="org-sold__name" title={p.name}>
                    {shortName(p)}
                  </span>
                  <span className="org-pre__month">{monthLabel(p.releaseMonth)}</span>
                </li>
              ))}
            </ul>
            <p className="org-more">
              <Link className="org-link" to={sectionPath("Pre-Orders")}>
                See all pre-orders
              </Link>
            </p>
          </div>
        </section>
      )}

      <section className="org-band org-band--end" aria-labelledby="org-talk">
        <div className="org-in org-talk">
          <h2 id="org-talk" className="org-h2">
            Talk to us
          </h2>
          <p className="org-lead">Running an event and looking for vendors? Write to us with the dates, the venue and the table size.</p>
          <p className="org-mail">
            <a className="org-mail__addr" href={mailto}>
              {SUPPORT_EMAIL}
            </a>
            <CopyEmail />
          </p>
          <p className="org-actions">
            <a
              className="org-btn org-btn--soft"
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Spin Hobby on Instagram (opens in a new tab)"
            >
              Instagram
            </a>
            <a
              className="org-btn org-btn--soft"
              href={DISCORD_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Spin Hobby on Discord (opens in a new tab)"
            >
              Discord
            </a>
          </p>
        </div>
      </section>
    </main>
  );
}
