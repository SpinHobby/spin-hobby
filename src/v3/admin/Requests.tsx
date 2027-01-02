import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { dateLabel } from "../format";
import { resized } from "../photo";
import { Banner, Button, Card, EmptyState, SelectField } from "../../components";
import { isOn } from "../../features";
import { shopWhen } from "../../shopTime";
import { productPath } from "../storefront/data";
import type { Product } from "../types";
import type { Ctx } from "./Screens";
import { useProductSearch } from "./useProductSearch";

/** A listing to send shoppers to: what the search shows of it, and the answer needs. */
type Listing = Pick<Product, "id" | "name" | "images">;

/** One item shoppers asked for, as GET /admin/requests returns it. */
interface RequestedItem {
  productId: string;
  name: string;
  image: string | null;
  status: string | null;
  count: number;
  latestAt: string;
  requests: { id: string; email: string; note: string | null; createdAt: string }[];
}

/** One item kept for a shopper who asked for it (only sent while the server's ITEM_HOLDS is on). */
interface KeptHold {
  id: string;
  productId: string | null;
  name: string;
  email: string;
  until: string;
  state: "kept" | "checkout" | "broken";
}

/** The most days the server keeps an item for. */
const MAX_HOLD_DAYS = 7;
const daysWord = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const canBuy = (status: string | null | undefined) => ["in", "low", "pre"].includes(String(status));

/**
 * Admin > Requests: "Ask us to find one" requests shoppers left on sold items, the most wanted first. One answer goes to everyone
 * waiting for an item: found (with a note and the listing to buy), or not found. Answering emails them and closes their requests.
 */
export function RequestsScreen({ ctx }: { ctx: Ctx }) {
  const [items, setItems] = useState<RequestedItem[] | null>(null);
  const [holds, setHolds] = useState<KeptHold[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<{ items: RequestedItem[]; holds?: KeptHold[] }>("/admin/requests")
      .then((r) => {
        setItems(r.items);
        setHolds(isOn("foundItemHolds") ? (r.holds ?? null) : null);
      })
      .catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  const waiting = items?.reduce((n, i) => n + i.count, 0) ?? 0;
  return (
    <div className="ad-requests">
      <p className="ad-muted">
        Shoppers press "Ask us to find one" on a sold item and leave their email. Nobody has paid and nothing is promised. The items asked
        for most are first: that is what to look for at the next buy. Your answer is emailed to everyone waiting for that item, once.
        {items && waiting > 0 && ` ${waiting} request${waiting === 1 ? "" : "s"} waiting.`}
      </p>
      {error && (
        <Banner tone="error" action={{ label: "Retry", onClick: load }}>
          {error}
        </Banner>
      )}
      {!!holds?.length && <KeptItems holds={holds} ctx={ctx} onDone={load} />}
      {items === null ? (
        !error && <div className="sh-skeleton" style={{ height: 120 }} />
      ) : items.length === 0 ? (
        <EmptyState title="Nothing waiting">Requests from sold items show up here.</EmptyState>
      ) : (
        items.map((item) => <RequestCard key={item.productId} item={item} canKeep={holds !== null} ctx={ctx} onDone={load} />)
      )}
    </div>
  );
}

/** The items kept for a shopper now, each with a way to put it back on sale early. */
function KeptItems({ holds, ctx, onDone }: { holds: KeptHold[]; ctx: Ctx; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const release = async (h: KeptHold) => {
    if (!window.confirm(`Stop keeping ${h.name} for ${h.email}? Anyone can then buy it. The shopper is not told.`)) return;
    setBusy(true);
    try {
      await api(`/admin/requests/holds/${h.id}/release`, { method: "POST" });
      ctx.flash("No longer kept");
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(false);
      onDone();
    }
  };
  return (
    <Card title="Kept for a shopper">
      <ul className="ad-request ad-request__holds">
        {holds.map((h) => (
          <li key={h.id}>
            <span>
              <b>{h.productId ? <a href={productPath({ id: h.productId, name: h.name })}>{h.name}</a> : h.name}</b>
              <span>
                {h.email} · until {shopWhen(h.until)}
              </span>
              {h.state === "checkout" && <span>In this shopper's checkout now.</span>}
              {h.state === "broken" && (
                <span className="ad-request__broken" role="alert">
                  None left for this shopper: it may have sold at a booth, or been hidden. They see it as sold out, so write to them.
                </span>
              )}
            </span>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void release(h)}>
              Stop keeping it
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function RequestCard({ item, canKeep, ctx, onDone }: { item: RequestedItem; canKeep: boolean; ctx: Ctx; onDone: () => void }) {
  const [message, setMessage] = useState("");
  const [find, setFind] = useState("");
  // the listing shoppers are sent to: the item itself once it is back in stock, or another listing picked here
  const [listing, setListing] = useState<Listing | null>(null);
  // one unit kept for one of them, for a number of days: both are staff's choice each time, and nobody is the start
  const [keepFor, setKeepFor] = useState("");
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  const back = canBuy(item.status);
  // the whole shop, for what can be bought now; one more than is shown, as the item asked for may be among them
  const search = useProductSearch<Listing>(find, "status=in,low,pre&limit=7");
  const found = (search.found ?? []).filter((p) => p.id !== item.productId).slice(0, 6);

  const answer = async (isFound: boolean) => {
    const people = `${item.count} shopper${item.count === 1 ? "" : "s"}`;
    const keeping = isFound ? item.requests.find((r) => r.id === keepFor) : undefined;
    const keepWords = keeping ? ` One is kept for ${keeping.email} for ${daysWord(Number(days))}.` : "";
    if (!window.confirm(isFound ? `Email ${people} that you have one?${keepWords}` : `Email ${people} that it could not be found?`)) return;
    setBusy(true);
    try {
      // `failed` (refused, still waiting) and `unsure` (no answer, not sent again) are missing from an older API
      const r = await api<{ sent: number; failed?: number; unsure?: number; kept?: { until: string } | null }>(
        `/admin/requests/${encodeURIComponent(item.productId)}/answer`,
        {
          method: "POST",
          body: JSON.stringify({
            found: isFound,
            message: message.trim() || null,
            buyProductId: isFound ? (listing?.id ?? null) : null,
            ...(keeping ? { holdRequestId: keeping.id, holdDays: Number(days) } : {}),
          }),
        },
      );
      const parts = [`Emailed ${r.sent} shopper${r.sent === 1 ? "" : "s"}`];
      if (r.failed) parts.push(`${r.failed} not sent, still waiting`);
      if (r.unsure) parts.push(`${r.unsure} may not have arrived`);
      if (keeping) parts.push(r.kept ? `kept until ${shopWhen(r.kept.until)}` : "nothing is kept: that email was not sent");
      ctx.flash(parts.join(" · "));
      onDone();
    } catch (e) {
      ctx.flash(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={
        <span className="ad-request__title">
          {item.image ? <img src={resized(item.image, 96)} alt="" /> : <i aria-hidden />}
          <span>
            {item.name}
            <b>
              {item.count} asked · latest {dateLabel(item.latestAt)}
            </b>
          </span>
        </span>
      }
      action={
        item.status ? (
          <a className="ad-muted ad-sm" href={productPath({ id: item.productId, name: item.name })} target="_blank" rel="noreferrer">
            Open ↗
          </a>
        ) : (
          <span className="ad-muted ad-sm">No longer in the shop</span>
        )
      }
    >
      <div className="ad-request">
        <ul className="ad-request__people">
          {item.requests.map((r) => (
            <li key={r.id}>
              <span>{r.email}</span>
              {r.note && <em>"{r.note}"</em>}
              <span className="ad-muted ad-sm">{dateLabel(r.createdAt)}</span>
            </li>
          ))}
        </ul>
        <label className="ad-request__field">
          <span className="ad-sm">A line for the shopper (optional): the price and when, or why not</span>
          <textarea className="sh-input" rows={2} maxLength={600} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <div className="ad-request__field">
          <span className="ad-sm">
            {back
              ? "This item is back in stock, so the email links to it. Or pick another listing:"
              : "The email needs a listing a shopper can buy. This item is still sold out, so pick the new listing:"}
          </span>
          {listing ? (
            <span className="ad-request__picked">
              {listing.name}
              <button type="button" className="ad-link" onClick={() => setListing(null)}>
                Change
              </button>
            </span>
          ) : (
            <>
              <input
                className="sh-input"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="Find a listing in stock by name or series"
                aria-label="Find a listing in stock"
              />
              {found.length > 0 && (
                <ul className="ad-ads__found">
                  {found.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => setListing(p)}>
                        {p.images[0] ? <img src={resized(p.images[0], 96)} alt="" /> : <i aria-hidden />}
                        <span>{p.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {search.searching ? (
                found.length === 0 && <span className="ad-muted ad-sm">Searching…</span>
              ) : search.failed ? (
                <span className="ad-muted ad-sm" role="alert">
                  The search did not work. Change a letter to try again.
                </span>
              ) : (
                search.found && found.length === 0 && <span className="ad-muted ad-sm">No listing in stock matches.</span>
              )}
            </>
          )}
        </div>
        {canKeep && (
          <div className="ad-request__keep">
            <SelectField
              label="Keep one for"
              options={[
                { value: "", label: "Nobody: the first to check out gets it" },
                ...item.requests.map((r) => ({ value: r.id, label: r.email })),
              ]}
              value={keepFor}
              onChange={(e) => setKeepFor(e.target.value)}
            />
            {keepFor && (
              <SelectField
                label="For how long"
                placeholder="Choose the days"
                options={Array.from({ length: MAX_HOLD_DAYS }, (_, i) => ({ value: String(i + 1), label: daysWord(i + 1) }))}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            )}
            {keepFor && item.count > 1 && (
              <p className="ad-muted ad-sm">
                The others are told you have one and that the first to check out gets it. If this is your only one, they see it as not
                available until the time is over.
              </p>
            )}
          </div>
        )}
        <div className="ad-review__actions">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void answer(false)}>
            Could not find it
          </Button>
          <Button
            size="sm"
            disabled={busy || (!back && !listing) || (!!keepFor && !days)}
            title={
              !back && !listing
                ? "Pick the listing a shopper can buy first"
                : keepFor && !days
                  ? "Choose how many days to keep it"
                  : undefined
            }
            onClick={() => void answer(true)}
          >
            We have one: email {item.count}
          </Button>
        </div>
      </div>
    </Card>
  );
}
