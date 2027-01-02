import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Banner, Card } from "../../components";

interface SetupItem {
  key: string;
  title: string;
  state: "ok" | "missing" | "off" | "check";
  /** How it stands, and what it costs when it is not set. */
  says: string;
  /** The next step; empty when there is nothing to do. */
  fix: string;
  where: string;
}
export interface Setup {
  environment: "live" | "staging" | "local";
  environmentSays: string;
  groups: { key: string; title: string; items: SetupItem[] }[];
}
type Row = SetupItem & { group: string };

/** One list of settings, under the names of their groups. */
function Rows({ rows }: { rows: Row[] }) {
  const groups = [...new Set(rows.map((r) => r.group))];
  return groups.map((group) => (
    <div key={group} className="ad-setup__group">
      <div className="ad-strong ad-sm ad-muted">{group}</div>
      <ul>
        {rows
          .filter((r) => r.group === group)
          .map((r) => (
            <li key={r.key}>
              <span className="ad-strong">{r.title}</span>
              <span>{r.says}</span>
              {r.fix && <span>{r.fix}</span>}
              {(r.fix || r.state !== "ok") && <span className="ad-muted ad-sm">Where: {r.where}</span>}
            </li>
          ))}
      </ul>
    </div>
  ));
}

/**
 * Admin > Settings, for the owner: which of the server's settings are set, what each missing one costs and where to set it. The server
 * only ever says set or not set, counts and on/off, never a value. Nothing on a server that does not have the list yet.
 */
export function SetupChecklist() {
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["admin", "ops", "setup"],
    queryFn: () => api<Setup>("/admin/ops/setup"),
    retry: false,
  });
  if ((error as { status?: number } | null)?.status === 404) return null;
  const rows: Row[] = data?.groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title }))) ?? [];
  const inState = (state: SetupItem["state"]) => rows.filter((r) => r.state === state);
  const toFix = inState("missing");
  const folded = [
    { title: "To look at yourself", rows: inState("check") },
    { title: "Off or not needed here", rows: inState("off") },
    { title: "Fine", rows: inState("ok") },
  ].filter((part) => part.rows.length > 0);
  return (
    <Card
      title="Server checklist"
      padded
      className="ad-setup"
      action={
        <button type="button" className="ad-link" disabled={isFetching} onClick={() => void refetch()}>
          {isFetching && data ? "Checking…" : "Check again"}
        </button>
      }
    >
      {error && (
        <Banner tone="error">
          {data ? "Couldn't check again. What you see is from before." : "Couldn't load the checklist. Try again in a moment."}
        </Banner>
      )}
      {!data && !error && <p className="ad-muted ad-sm">Checking the server's settings…</p>}
      {data && (
        <>
          <p className="ad-muted ad-sm">
            {data.environmentSays} Passwords and keys are never shown here. After a change in Render the server restarts; then check again.
          </p>
          {toFix.length > 0 ? (
            <section aria-label="To fix first">
              <div className="ad-strong">To fix first ({toFix.length})</div>
              <Rows rows={toFix} />
            </section>
          ) : (
            <Banner tone="success">Nothing to fix.</Banner>
          )}
          {folded.map((part) => (
            <details key={part.title}>
              <summary>
                {part.title} ({part.rows.length})
              </summary>
              <Rows rows={part.rows} />
            </details>
          ))}
        </>
      )}
    </Card>
  );
}
