import { useState } from "react";
import { Button, ConfirmDialog } from "../../components";
import { api } from "../../lib/api";

/** What the server says after "Zero & hide" or "Unarchive & show". */
export interface ZeroHideResult {
  visible: boolean;
  archived: boolean;
  /** Only after a Zero & hide: the stock is now 0. */
  stock?: number;
  warning?: string | null;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/**
 * One button that takes a product off sale everywhere, or puts it back:
 *  - shown on the website → "Zero & hide": stock 0, hidden from the website, archived in Square (off the POS and Square Online);
 *  - hidden → "Unarchive & show": unarchived in Square and shown on the website; the stock is left as it is.
 * It asks first, shows "Hiding…" / "Showing…" while it works, then a ✓ or ✗ line next to it (and a toast through `flash`).
 */
export function ZeroHideButton({
  id,
  name,
  shown,
  source,
  retired = false,
  onDone,
  flash,
}: {
  id: string;
  name: string;
  /** Is the product on the website now? Picks which of the two the button does. */
  shown: boolean;
  source: "square" | "manual";
  retired?: boolean;
  onDone: (result: ZeroHideResult) => void;
  flash?: (message: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const inSquare = source === "square";

  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await api<ZeroHideResult>(`/admin/products/${encodeURIComponent(id)}/${shown ? "zero-and-hide" : "unarchive-and-show"}`, {
        method: "POST",
      });
      const text = shown
        ? inSquare
          ? "Stock 0, hidden from the website and archived in Square"
          : "Stock 0 and hidden from the website"
        : (r.warning ??
          (inSquare
            ? "Unarchived in Square and shown again. Set the stock when it's back."
            : "Shown again. Set the stock when it's back."));
      setResult({ tone: r.warning ? "warn" : "ok", text });
      flash?.(`${name}: ${text}`);
      onDone(r);
    } catch (e) {
      const text = errMsg(e);
      setResult({ tone: "error", text });
      flash?.(`${name}: ${text}`);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  return (
    // the row behind it opens the product on a click: clicks in here (the dialog too) stay here
    <span className="ad-zh" onClick={(e) => e.stopPropagation()}>
      <Button
        size="sm"
        variant={shown ? "danger" : "ghost"}
        loading={busy}
        disabled={retired || busy}
        title={
          retired
            ? "Retired products can't be changed"
            : shown
              ? `Stock to 0, hide from the website${inSquare ? " and archive in Square" : ""}`
              : `${inSquare ? "Unarchive in Square and show" : "Show"} on the website again`
        }
        onClick={() => setAsking(true)}
      >
        {busy ? (shown ? "Hiding…" : "Showing…") : shown ? "Zero & hide" : "Unarchive & show"}
      </Button>
      {result && (
        <span role="status" className={`ad-zh__note is-${result.tone}`}>
          {result.tone === "error" ? "✗" : result.tone === "warn" ? "⚠" : "✓"} {result.text}
        </span>
      )}
      {asking &&
        (shown ? (
          <ConfirmDialog
            title="Zero & hide?"
            danger
            busy={busy}
            confirmLabel="Zero & hide"
            onCancel={() => setAsking(false)}
            onConfirm={() => void run()}
            message={
              <p>
                <b>{name}</b>: the stock becomes <b>0</b> and it is hidden from the website
                {inSquare ? (
                  <>
                    {" "}
                    and <b>archived in Square</b> (gone from the Square POS and Square Online)
                  </>
                ) : null}
                . Nothing is deleted: “Unarchive & show” brings it back.
              </p>
            }
          />
        ) : (
          <ConfirmDialog
            title="Unarchive & show?"
            busy={busy}
            confirmLabel="Unarchive & show"
            onCancel={() => setAsking(false)}
            onConfirm={() => void run()}
            message={
              <p>
                <b>{name}</b> {inSquare ? "is unarchived in Square and " : ""}shows on the website again. The stock stays as it is (0 after
                Zero & hide), so it shows as sold out until you set the stock.
              </p>
            }
          />
        ))}
    </span>
  );
}
