import { useState } from "react";
import { api } from "../../lib/api";
import type { Ctx } from "./Screens";

/**
 * The Reject button of a draft. It asks for a reason on the card: window.prompt is blocked in some browsers ("prompt() is not supported"), so
 * Reject did nothing (2026-11-20).
 */
export function RejectDraft({
  draftId,
  ctx,
  busy,
  onBusy,
  onDone,
}: {
  draftId: string;
  ctx: Ctx;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const reject = async () => {
    onBusy(true);
    try {
      await api(`/admin/imports/${draftId}/reject`, { method: "POST", body: JSON.stringify({ reason: reason.trim() || null }) });
      setRejecting(false);
      onDone();
    } catch (e) {
      ctx.flash(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      onBusy(false);
    }
  };
  if (!rejecting)
    return (
      <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => setRejecting(true)} disabled={busy}>
        Reject
      </button>
    );
  return (
    <>
      <input
        className="sh-input"
        placeholder="Why reject it? (optional)"
        value={reason}
        autoFocus
        onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void reject();
          if (e.key === "Escape") setRejecting(false);
        }}
      />
      <button type="button" className="sh-btn ad-btn-sm" onClick={() => void reject()} disabled={busy}>
        Confirm reject
      </button>
      <button type="button" className="sh-btn sh-btn--ghost ad-btn-sm" onClick={() => setRejecting(false)} disabled={busy}>
        Cancel
      </button>
    </>
  );
}
