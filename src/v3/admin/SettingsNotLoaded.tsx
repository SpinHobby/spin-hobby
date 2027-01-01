import { Button } from "../../components";
import type { Ctx } from "./Screens";

/** Shown in place of a form on the shop's settings until the real ones have come, so made-up values are never shown or saved. */
export function SettingsNotLoaded({ ctx }: { ctx: Ctx }) {
  if (ctx.data.loading) return <p className="ad-muted">Loading…</p>;
  return (
    <p className="ad-muted" role="alert">
      The settings could not load.{" "}
      <Button variant="ghost" size="sm" onClick={ctx.reload}>
        Try again
      </Button>
    </p>
  );
}
