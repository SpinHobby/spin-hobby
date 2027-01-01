import { FormEvent, useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { refusedAddress } from "../email/refusal";
import { normalizeStatus, price, type Currency } from "../format";
import { productPhoto } from "../photo";
import type { Product } from "../types";
import { productPath } from "./data";
import { type ArrivalKind, useAddOns, useArrivalKinds, useBoughtTogether } from "./suggestionData";
import { PriceTag } from "./ProductViews";

/**
 * Suggestions worked out from the shop's own paid orders (spin-hobby-server: src/modules/catalog/recommendations.service.ts),
 * and the product page's "email me" box for new pre-orders and new arrivals (src/modules/reminders).
 */

/** "Frequently bought together" on a product page: this item plus what was bought with it, ticked, and one button for all. */
export function BoughtTogether({ p, currency, onAddAll }: { p: Product; currency: Currency; onAddAll: (products: Product[]) => void }) {
  const others = useBoughtTogether(p.id);
  const [off, setOff] = useState<Set<string>>(new Set());
  useEffect(() => setOff(new Set()), [p.id]);
  if (!others.length || normalizeStatus(p.status) === "out") return null;
  const chosen = [p, ...others.filter((o) => !off.has(o.id))];
  const total = chosen.reduce((s, x) => s + x.priceCents, 0);
  const toggle = (id: string) =>
    setOff((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <section className="sf-together" aria-labelledby="together-title">
      <h2 id="together-title" className="sh-display">
        Frequently bought together
      </h2>
      <p className="sf-muted sf-together__why">From what other collectors bought with this.</p>
      <div className="sf-together__row">
        {[p, ...others].map((x, i) => (
          <div key={x.id} className="sf-together__item">
            {i > 0 && (
              <span className="sf-together__plus" aria-hidden>
                +
              </span>
            )}
            <Link to={productPath(x)} className={`sh-thumb ${x.images[0] ? "" : "sh-ph sh-ph--sm"}`} aria-label={x.name}>
              {x.images[0] && <img {...productPhoto(x, x.images[0], 160)} alt="" />}
            </Link>
          </div>
        ))}
      </div>
      <ul className="sf-together__list">
        {[p, ...others].map((x, i) => (
          <li key={x.id}>
            <label>
              <input type="checkbox" checked={i === 0 || !off.has(x.id)} disabled={i === 0} onChange={() => toggle(x.id)} />
              <span>
                {i === 0 ? <b>This item: </b> : null}
                {x.name}
              </span>
            </label>
            <PriceTag cents={x.priceCents} currency={currency} />
          </li>
        ))}
      </ul>
      <button type="button" className="sh-btn sf-together__add" onClick={() => onAddAll(chosen)}>
        Add {chosen.length === 1 ? "it" : `all ${chosen.length}`} to cart · {price(total, currency)}
      </button>
    </section>
  );
}

/** Checkout's add-ons: up to 3 cheap extras for this cart, each one click to add. Nothing when there are none. */
export function CheckoutAddOns({ itemIds, currency, onAdd }: { itemIds: string[]; currency: Currency; onAdd: (p: Product) => void }) {
  const items = useAddOns(itemIds);
  if (!items.length) return null;
  return (
    <section className="sf-picks co-addons" aria-labelledby="addons-title">
      <div id="addons-title" className="sf-picks__title">
        Often added at checkout
      </div>
      {items.map((p) => (
        <div key={p.id} className="sf-pick">
          <span className="sf-pick__open">
            <span className={`sh-thumb ${p.images[0] ? "" : "sh-ph sh-ph--sm"}`} style={{ width: 40, height: 40 }}>
              {p.images[0] && <img {...productPhoto(p, p.images[0], 80)} alt="" />}
            </span>
            <span className="sf-pick__name">{p.name}</span>
          </span>
          <button
            type="button"
            className="sf-pick__add"
            onClick={() => onAdd(p)}
            aria-label={`+ ${price(p.priceCents, currency)}: add ${p.name} to this order`}
          >
            + {price(p.priceCents, currency)}
          </button>
        </div>
      ))}
    </section>
  );
}

/** One tick box of the follow box: the list it joins (the API's path) and what it follows. */
interface FollowOption {
  path: "/follows" | "/arrival-follows";
  kind: ArrivalKind;
  name: string;
}
const optionKey = (o: FollowOption) => `${o.path}/${o.kind}`;

/** What this product offers to follow for new pre-orders: its series and its maker. */
const preorderOptions = (p: Pick<Product, "series" | "manufacturer">): FollowOption[] => [
  ...(p.series ? [{ path: "/follows", kind: "series", name: p.series } as const] : []),
  ...(p.manufacturer ? [{ path: "/follows", kind: "maker", name: p.manufacturer } as const] : []),
];
/** And for new arrivals in stock: its series, its maker and its character. */
const arrivalOptions = (p: Pick<Product, "series" | "manufacturer" | "character">): FollowOption[] => [
  ...(p.series ? [{ path: "/arrival-follows", kind: "series", name: p.series } as const] : []),
  ...(p.manufacturer ? [{ path: "/arrival-follows", kind: "maker", name: p.manufacturer } as const] : []),
  ...(p.character ? [{ path: "/arrival-follows", kind: "character", name: p.character } as const] : []),
];

/**
 * "Email me new pre-orders from Frieren / Good Smile Company": the series and the maker of this product, ticked, and an email
 * (filled in when known). Where the server offers it, also "Tell me when more Frieren arrives", and new arrivals from the maker or with
 * the character: a separate yes, so those start unticked. Every email has a stop link.
 */
export function FollowBox({ p, email }: { p: Product; email: string | null }) {
  const arrivalKinds = useArrivalKinds();
  const preorders = preorderOptions(p);
  const arrivals = arrivalOptions(p).filter((o) => arrivalKinds.includes(o.kind));
  const [value, setValue] = useState(email ?? "");
  const [picked, setPicked] = useState<Set<string>>(new Set(preorders.map(optionKey)));
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  /** What the error is about, when it is something in the form. */
  const [wrong, setWrong] = useState<"email" | "ticks" | null>(null);
  /** Times sent with nothing ticked. Each is a new alert, as the same words in the same one are not read out again. */
  const [unticked, setUnticked] = useState(0);
  const errorId = useId();
  useEffect(() => {
    setState("idle");
    setError("");
    setPicked(new Set(preorderOptions({ series: p.series, manufacturer: p.manufacturer }).map(optionKey)));
  }, [p.id, p.series, p.manufacturer]);
  useEffect(() => {
    if (email) setValue((cur) => cur || email);
  }, [email]);
  if (!preorders.length && !arrivals.length) return null;

  const chosen = (options: FollowOption[]) => options.filter((o) => picked.has(optionKey(o)));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const follows = chosen([...preorders, ...arrivals]);
    if (!follows.length) {
      setWrong("ticks");
      setUnticked((n) => n + 1);
      return setError("Tick at least one.");
    }
    setState("busy");
    setError("");
    setWrong(null);
    try {
      for (const o of follows)
        await api(o.path, { method: "POST", body: JSON.stringify({ email: value.trim(), kind: o.kind, name: o.name }) });
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that.");
      setWrong(refusedAddress(err) ? "email" : null);
      setState("idle");
    }
  };

  if (state === "done") {
    const names = (options: FollowOption[]) =>
      [...new Set(options.map((o) => o.name))].reduce((list, name, i, all) => list + (i < all.length - 1 ? ", " : " and ") + name);
    const when = [
      chosen(preorders).length ? `new pre-orders open for ${names(chosen(preorders))}` : "",
      chosen(arrivals).length ? `something new arrives for ${names(chosen(arrivals))}` : "",
    ].filter(Boolean);
    return (
      <div className="sf-follow is-done" role="status">
        ✓ We'll email {value.trim()} when {when.join(" and when ")}.
      </div>
    );
  }
  const boxes = (options: FollowOption[], labelId: string) => (
    <div
      className="sf-follow__options"
      role="group"
      aria-labelledby={labelId}
      aria-describedby={error && wrong === "ticks" ? errorId : undefined}
    >
      {options.map((o) => (
        <label key={optionKey(o)}>
          <input
            type="checkbox"
            checked={picked.has(optionKey(o))}
            onChange={() =>
              setPicked((cur) => {
                const next = new Set(cur);
                if (next.has(optionKey(o))) next.delete(optionKey(o));
                else next.add(optionKey(o));
                return next;
              })
            }
          />
          {o.path === "/arrival-follows" && o.kind === "series" ? (
            `Tell me when more ${o.name} arrives`
          ) : (
            <>
              {o.name} <span className="sf-muted">({o.kind})</span>
            </>
          )}
        </label>
      ))}
    </div>
  );
  return (
    <form className="sf-follow" onSubmit={submit} aria-labelledby="follow-title">
      <div id="follow-title" className="sf-follow__title">
        {arrivals.length ? "Hear about new items first" : "Get new pre-orders first"}
      </div>
      {preorders.length > 0 && (
        <>
          <p id="follow-preorders" className="sf-muted">
            An email when a new pre-order opens from:
          </p>
          {boxes(preorders, "follow-preorders")}
        </>
      )}
      {arrivals.length > 0 && (
        <>
          <p id="follow-arrivals" className="sf-muted">
            At most one email a day about new items in stock:
          </p>
          {boxes(arrivals, "follow-arrivals")}
        </>
      )}
      <div className="sf-follow__row">
        <input
          className="sh-input"
          type="email"
          required
          placeholder="you@example.com"
          aria-label="Your email"
          aria-invalid={error && wrong === "email" ? true : undefined}
          aria-describedby={error && wrong !== "ticks" ? errorId : undefined}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="sh-btn" disabled={state === "busy"}>
          {state === "busy" ? "Saving…" : "Email me"}
        </button>
      </div>
      {error && (
        <span key={unticked} id={errorId} className="sf-error" role="alert">
          {error}
        </span>
      )}
      <span className="sf-muted sf-follow__small">
        {arrivals.length ? "Only news about what you tick." : "Only pre-order news for what you tick."} Every email has a link to stop.
      </span>
    </form>
  );
}

/** "Email me new pre-orders, once a week": every new pre-order in one weekly email (spin-hobby-server: follows kind "all"). */
export function PreorderDigestBox({ email }: { email: string | null }) {
  const [value, setValue] = useState(email ?? "");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  const [badEmail, setBadEmail] = useState(false);
  const errorId = useId();
  useEffect(() => {
    if (email) setValue((cur) => cur || email);
  }, [email]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState("busy");
    setError("");
    setBadEmail(false);
    try {
      await api("/follows", { method: "POST", body: JSON.stringify({ email: value.trim(), kind: "all" }) });
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that.");
      setBadEmail(refusedAddress(err));
      setState("idle");
    }
  };

  if (state === "done")
    return (
      <div className="sf-follow sf-digest is-done" role="status">
        ✓ We'll email {value.trim()} when new pre-orders open, before they close.
      </div>
    );
  return (
    <form className="sf-follow sf-digest" onSubmit={submit} aria-labelledby="digest-title">
      <div id="digest-title" className="sf-follow__title">
        New pre-orders in your inbox
      </div>
      <div className="sf-follow__row">
        <input
          className="sh-input"
          type="email"
          required
          placeholder="you@example.com"
          aria-label="Your email"
          aria-invalid={badEmail || undefined}
          aria-describedby={error ? errorId : undefined}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="sh-btn" disabled={state === "busy"}>
          {state === "busy" ? "Saving…" : "Email me"}
        </button>
      </div>
      {error && (
        <span id={errorId} className="sf-error" role="alert">
          {error}
        </span>
      )}
      <span className="sf-muted sf-follow__small">Only when there's something new. Every email has a link to stop.</span>
    </form>
  );
}
