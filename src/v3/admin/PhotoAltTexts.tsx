import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";

/** The longest alt text the API keeps (it cuts a longer one). */
const MAX = 125;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
type Alts = Record<string, string>;

/**
 * What each photo of a saved product shows, in words: one box per photo, saved when the person leaves the box or presses Enter.
 * `urls` are the photos the product has now, in order.
 */
export function PhotoAltTexts({ productId, urls, flash }: { productId: string; urls: string[]; flash?: (message: string) => void }) {
  const base = `/admin/products/${encodeURIComponent(productId)}`;
  // every photo that was asked about, "" when it has none; a photo not here yet can't be typed for
  const [alts, setAlts] = useState<Alts>({});
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  // changes when a photo comes, goes or is replaced (an edited photo takes over the old one's words)
  const list = JSON.stringify(urls);

  useEffect(() => {
    const asked = JSON.parse(list) as string[];
    if (!asked.length) return;
    let current = true;
    api<{ alts: Alts }>(`${base}/photo-alts`)
      .then((r) => {
        if (!current) return;
        setAlts(Object.fromEntries(asked.map((url) => [url, r.alts[url] ?? ""])));
        setError("");
      })
      .catch((e) => current && setError(errMsg(e)));
    return () => {
      current = false;
    };
  }, [base, list, attempt]);

  if (!urls.length) return null;

  const save = async (url: string, altText: string) => {
    const r = await api<{ alts: Alts }>(`${base}/photo-alt`, { method: "PUT", body: JSON.stringify({ url, altText }) });
    setAlts((now) => ({ ...now, [url]: r.alts[url] ?? "" }));
  };

  return (
    <div className="ad-alts" role="group" aria-label="Alt text">
      <div className="ad-muted ad-sm">
        <b>Alt text</b> · what each photo shows, in words, for screen readers and search engines. Without one, the product&apos;s name is
        used. Saved when you leave the box.
      </div>
      {error && (
        <span className="ad-error" role="alert">
          The alt texts could not be read: {error}{" "}
          <button type="button" className="ad-link" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </span>
      )}
      {urls.map((url, i) => (
        <AltText key={url} url={url} n={i + 1} saved={alts[url]} onSave={save} onFailed={flash} />
      ))}
    </div>
  );
}

/** One photo's box. `saved` is undefined until it has been read. */
function AltText({
  url,
  n,
  saved,
  onSave,
  onFailed,
}: {
  url: string;
  n: number;
  saved: string | undefined;
  onSave: (url: string, altText: string) => Promise<void>;
  onFailed?: (message: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null); // null: as saved
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const [error, setError] = useState("");
  const queue = useRef(Promise.resolve()); // one at a time, so an earlier text can't arrive last
  const text = typed ?? saved ?? "";

  const send = async (altText: string) => {
    setState("saving");
    setError("");
    try {
      await onSave(url, altText);
      setTyped((now) => (now === altText ? null : now)); // typed on meanwhile: that stays, to be saved in its turn
      setState("saved");
    } catch (e) {
      setState("");
      setError(errMsg(e));
      onFailed?.(`The alt text of photo ${n} was not saved: ${errMsg(e)}`); // the box may be gone with its drawer
    }
  };
  const save = () => {
    if (typed === null) return;
    if (typed.trim() === saved && state !== "saving") return setTyped(null);
    queue.current = queue.current.then(() => send(typed));
  };

  return (
    <div className="ad-alts__row">
      <img src={url} alt="" />
      <label className="ad-field">
        <span className="ad-field__top">
          Photo {n}
          <small className="ad-muted">
            {state === "saving" ? "Saving… " : state === "saved" && typed === null ? "Saved " : ""}
            {text.length}/{MAX}
          </small>
        </span>
        <input
          className="sh-input"
          aria-label={`Alt text of photo ${n}`}
          value={text}
          maxLength={MAX}
          disabled={saved === undefined}
          onChange={(e) => {
            setTyped(e.target.value);
            setError("");
          }}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            save();
          }}
        />
        {error && (
          <span className="ad-error" role="alert">
            Not saved: {error}
          </span>
        )}
      </label>
    </div>
  );
}
