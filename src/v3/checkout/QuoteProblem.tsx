/*
 * What is wrong with the priced cart, and the button that puts it right. On phones the order summary is folded away, so checkout
 * says it above the Pay button too (QuoteProblem); the summary keeps its own copy of the warnings (CartChanged), which is not announced.
 */

interface QuoteWarning {
  variationId: string;
  code: string;
  message: string;
}

/** "Your cart changed", what changed, and "Update my cart". The box around it is the caller's. */
export function CartChanged({ warnings, onUpdate }: { warnings: QuoteWarning[]; onUpdate: () => void }) {
  return (
    <>
      <b>Your cart changed</b>
      <ul>
        {warnings.map((w) => (
          <li key={w.variationId + w.code}>{w.message}</li>
        ))}
      </ul>
      <button type="button" className="sh-btn sh-btn--ghost" onClick={onUpdate}>
        Update my cart
      </button>
    </>
  );
}

/** Above the Pay button: the quote's warnings, or why the cart couldn't be priced with "Try again". Nothing when the quote is fine. */
export function QuoteProblem({
  id,
  warnings,
  error,
  onUpdate,
  onRetry,
}: {
  /** The pay button points at this with aria-describedby. */
  id: string;
  warnings: QuoteWarning[];
  error: string;
  onUpdate: () => void;
  onRetry: () => void;
}) {
  if (!warnings.length && !error) return null;
  return (
    <div id={id} className={`co-alert ${warnings.length ? "co-alert--warn" : "co-alert--error"}`} role="alert">
      {warnings.length ? (
        <CartChanged warnings={warnings} onUpdate={onUpdate} />
      ) : (
        <>
          <p className="co-alert__text">{error}</p>
          <button type="button" className="sh-btn sh-btn--ghost" onClick={onRetry}>
            Try again
          </button>
        </>
      )}
    </div>
  );
}
