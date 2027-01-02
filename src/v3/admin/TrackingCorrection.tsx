// Admin > Orders > a shipped order: its tracking, and "Correct tracking" for a number or carrier that was typed wrong, or a shipping
// email that never arrived. Hooked into the order drawer (Screens.tsx).
import { useState } from "react";
import { Button, CheckboxField } from "../../components";
import { api } from "../../lib/api";
import type { Order } from "../types";

export function TrackingCorrection({
  o,
  carriers,
  flash,
  update,
}: {
  o: Order;
  carriers: string[];
  flash: (m: string) => void;
  update: (patch: Partial<Order>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [email, setEmail] = useState(true);
  const [busy, setBusy] = useState(false);

  const start = () => {
    setCarrier(o.carrier ?? "");
    setTracking(o.tracking_number ?? "");
    setEmail(true);
    setOpen(true);
  };

  const save = async () => {
    const trackingNumber = tracking.trim();
    if (!trackingNumber) {
      flash("Add a tracking number first");
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ changed: boolean; customerEmailed: boolean }>(`/admin/orders/${o.id}/tracking`, {
        method: "POST",
        body: JSON.stringify({ trackingNumber, carrier, emailCustomer: email }),
      });
      update({ tracking_number: trackingNumber, carrier: carrier || null });
      const saved = r.changed ? `Order #${o.id} tracking corrected` : `Order #${o.id} tracking is unchanged`;
      const emailed = r.customerEmailed
        ? " · customer emailed"
        : email
          ? " · no email sent (check the email settings, then save it again)"
          : " · customer not emailed";
      flash(saved + emailed);
      if (r.customerEmailed || !email) setOpen(false);
    } catch (e) {
      flash(e instanceof Error ? e.message : "Couldn't correct the tracking.");
    } finally {
      setBusy(false);
    }
  };

  // a carrier saved as something else (or not at all) stays as it is until staff pick another
  const choices = carriers.includes(carrier) ? carriers : [...carriers, carrier];
  return (
    <>
      <div className="ad-callout">
        <span>
          Shipped with <b>{o.carrier ?? "carrier"}</b> · {o.tracking_number ?? "no tracking number"}
        </span>
        {!open && (
          <Button variant="ghost" size="sm" onClick={start}>
            Correct tracking
          </Button>
        )}
      </div>
      {open && (
        <div>
          <div className="ad-grid2 ad-grid2--track">
            <label className="ad-field">
              Carrier
              <select className="sh-input" value={carrier} onChange={(e) => setCarrier(e.target.value)} disabled={busy}>
                {choices.map((c) => (
                  <option key={c} value={c}>
                    {c || "Not given"}
                  </option>
                ))}
              </select>
            </label>
            <label className="ad-field">
              Tracking number
              <input className="sh-input" value={tracking} onChange={(e) => setTracking(e.target.value)} disabled={busy} />
            </label>
          </div>
          <div className="ad-between" style={{ marginTop: 10 }}>
            <CheckboxField
              label="Email the buyer the tracking again"
              checked={email}
              onChange={(e) => setEmail(e.target.checked)}
              disabled={busy}
            />
            <span className="ad-row-gap">
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button size="sm" onClick={save} loading={busy}>
                Save
              </Button>
            </span>
          </div>
        </div>
      )}
    </>
  );
}
