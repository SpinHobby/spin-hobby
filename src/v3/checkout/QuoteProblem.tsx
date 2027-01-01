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

/**
 * Above the Pay button: that the delivery option chosen went or the code was taken off, and the quote's warnings, or why the cart couldn't be priced with "Try again".
 * Nothing when the quote is fine.
 */
export function QuoteProblem({
  id,
  codeOff,
  optionGone,
  warnings,
  error,
  onUpdate,
  onRetry,
}: {
  /** The pay button points at this with aria-describedby. */
  id: string;
  /** Why the total rose when a code that applied was taken off, or "". Paying stays possible. */
  codeOff: string;
  /** That the delivery option the shopper chose isn't offered any more, and which one is selected, or "". Paying stays possible. */
  optionGone: string;
  warnings: QuoteWarning[];
  error: string;
  onUpdate: () => void;
  onRetry: () => void;
}) {
  if (!codeOff && !optionGone && !warnings.length && !error) return null;
  return (
    <div id={id} className={`co-alert ${error && !warnings.length ? "co-alert--error" : "co-alert--warn"}`} role="alert">
      {optionGone && <p className="co-alert__text">{optionGone}</p>}
      {codeOff && <p className="co-alert__text">{codeOff}</p>}
      {warnings.length > 0 ? (
        <CartChanged warnings={warnings} onUpdate={onUpdate} />
      ) : (
        error && (
          <>
            <p className="co-alert__text">{error}</p>
            <button type="button" className="sh-btn sh-btn--ghost" onClick={onRetry}>
              Try again
            </button>
          </>
        )
      )}
    </div>
  );
}
