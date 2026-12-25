export interface SkippedProduct {
  name: string;
  reason: string;
}

/** The products that were left out, one line per reason, in words an admin can act on. */
function groupSkipped(skipped: SkippedProduct[]) {
  const words = (reason: string) =>
    /kept in our database/i.test(reason)
      ? "their photos are kept in our own database, not in Square, so change them in each product's own photo area"
      : reason.replace(/\.$/, "");
  const groups = new Map<string, string[]>();
  for (const s of skipped) groups.set(words(s.reason), [...(groups.get(words(s.reason)) ?? []), s.name]);
  return [...groups].map(([reason, names]) => ({ reason, names }));
}

/** What the photo queue did not take from a batch, and why: a line per reason that opens to the products' names. */
export function SkippedProducts({ skipped }: { skipped: SkippedProduct[] }) {
  return (
    <>
      {groupSkipped(skipped).map((g) => (
        <details key={g.reason} className="ad-photoq__skipped">
          <summary>
            {g.names.length} product{g.names.length === 1 ? "" : "s"} left out: {g.reason}
          </summary>
          <ul>
            {g.names.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </details>
      ))}
    </>
  );
}
