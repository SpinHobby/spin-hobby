import { useState } from "react";
import { Button, CheckboxField, ConfirmDialog, Dialog, RadioGroup, TextField } from "../../components";
import { api } from "../../lib/api";
import { money } from "../format";
import type { Order } from "../types";

/**
 * The order drawer's Refund and Cancel order buttons (behind the `orderRefundTools` flag), each with its own dialog:
 *  - Refund: everything left or part of it (never more than is left, which it shows), and for the refund that completes the order a
 *    choice to put the items back on sale (ticked when the order has not shipped). Owner only, as on the server.
 *  - Cancel order: an unpaid checkout is let go at once (staff); a paid order that has not shipped is refunded in full, restocked and
 *    the buyer emailed (owner). A shipped order has no Cancel: refund it instead.
 * Each dialog sends one request key for as long as it is open, so a double press or a retry never refunds twice (POST
 * /admin/orders/:id/refund and /cancel, spin-hobby-server OrderRefundsService).
 */

/** The admin's order with what the server says was refunded so far. */
type RefundableOrder = Order & { refunded_cents?: number };

interface RefundAnswer {
  status: Order["status"];
  customerEmailed?: boolean;
  refundedCents?: number;
  remainingCents?: number;
  restocked?: boolean;
  restockError?: string;
  replayed?: boolean;
}

const PAID = ["paid", "preorder_reserved", "shipped", "fulfilled"];
const shipped = (o: Order) => o.status === "shipped" || !!o.shipped_at;
/** What is left to refund, in cents. */
const leftToRefund = (o: RefundableOrder) => Math.max(o.total_cents - (o.refunded_cents ?? 0), 0);
/** "12.50" → 1250; anything else (more than two decimals, letters, nothing) → null. */
const dollarsToCents = (text: string): number | null => {
  const t = text.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, part = ""] = t.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
};
const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** The flash after a refund or cancel: what happened to the money, the stock and the email. */
function outcome(res: RefundAnswer, what: string) {
  const parts = [what];
  if (res.replayed) parts.push("already done, nothing refunded twice");
  if (res.restocked) parts.push("items back on sale");
  if (res.restockError) parts.push(`items NOT back in Square (${res.restockError}); refund again to retry`);
  if (!res.replayed) parts.push(res.customerEmailed ? "customer emailed" : "no email sent (check the email settings)");
  return parts.join(" · ");
}

export function OrderMoneyActions({
  order,
  isOwner,
  disabled,
  flash,
  update,
  onClose,
}: {
  order: RefundableOrder;
  isOwner: boolean;
  /** Another action in the drawer is busy. */
  disabled: boolean;
  flash: (message: string) => void;
  update: (patch: Partial<RefundableOrder>) => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState<"" | "refund" | "cancel">("");
  const left = leftToRefund(order);
  const canRefund = PAID.includes(order.status) && left > 0;
  const unpaid = order.status === "pending";
  const canCancel = unpaid || (PAID.includes(order.status) && !shipped(order) && left > 0);
  const ownerOnly = !unpaid && !isOwner;
  const provider = order.provider === "square" ? "Square" : "PayPal";

  return (
    <div className="ad-row-gap">
      <Button
        variant="danger"
        onClick={() => setOpen("refund")}
        disabled={!canRefund || !isOwner || disabled}
        title={!isOwner ? "Only the owner can issue refunds" : undefined}
      >
        Refund
      </Button>
      {canCancel && (
        <Button
          variant="danger"
          onClick={() => setOpen("cancel")}
          disabled={ownerOnly || disabled}
          title={ownerOnly ? "Only the owner can cancel a paid order: it refunds the payment" : undefined}
        >
          Cancel order
        </Button>
      )}
      {open === "refund" && (
        <RefundDialog
          order={order}
          provider={provider}
          onClose={() => setOpen("")}
          onDone={(res) => {
            update({ status: res.status, refunded_cents: res.refundedCents ?? order.refunded_cents });
            flash(outcome(res, `Refund issued via ${provider}`));
            setOpen("");
            onClose();
          }}
        />
      )}
      {open === "cancel" && (
        <CancelDialog
          order={order}
          provider={provider}
          onClose={() => setOpen("")}
          onDone={(res) => {
            update({ status: res.status, refunded_cents: res.refundedCents ?? order.refunded_cents });
            flash(
              unpaid
                ? `Order #${order.id} cancelled · its items are free for other shoppers`
                : outcome(res, `Order #${order.id} cancelled and refunded`),
            );
            setOpen("");
            onClose();
          }}
        />
      )}
    </div>
  );
}

function RefundDialog({
  order,
  provider,
  onClose,
  onDone,
}: {
  order: RefundableOrder;
  provider: string;
  onClose: () => void;
  onDone: (res: RefundAnswer) => void;
}) {
  const left = leftToRefund(order);
  const refunded = order.refunded_cents ?? 0;
  const [key] = useState(newKey);
  const [how, setHow] = useState<"all" | "part">("all");
  const [amountText, setAmountText] = useState("");
  const [restock, setRestock] = useState(!shipped(order));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const typed = dollarsToCents(amountText);
  const amount = how === "all" ? left : typed;
  const amountError =
    how === "part" && amountText.trim()
      ? typed === null || typed < 1
        ? "Enter an amount such as 12.50"
        : typed > left
          ? `At most ${money(left)} is left to refund`
          : null
      : null;
  const completes = amount === left;
  const valid = amount !== null && amount >= 1 && amount <= left;

  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<RefundAnswer>(`/admin/orders/${order.id}/refund`, {
        method: "POST",
        body: JSON.stringify({
          ...(how === "part" && !completes ? { amountCents: amount } : {}),
          restock: completes && restock,
          requestKey: key,
        }),
      });
      onDone(res);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={`Refund order #${order.id}`}
      onClose={busy ? () => undefined : onClose}
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Keep the money
          </Button>
          <Button variant="danger" onClick={submit} disabled={!valid} loading={busy}>
            {busy ? "Refunding…" : valid ? `Refund ${money(amount!)}` : "Refund"}
          </Button>
        </>
      }
    >
      <div className="ad-between ad-text2">
        <span>Paid</span>
        <span>{money(order.total_cents)}</span>
      </div>
      {refunded > 0 && (
        <div className="ad-between ad-text2">
          <span>Refunded so far</span>
          <span>−{money(refunded)}</span>
        </div>
      )}
      <div className="ad-between ad-strong">
        <span>Left to refund</span>
        <span>{money(left)}</span>
      </div>
      <RadioGroup
        label="How much"
        value={how}
        onChange={setHow}
        options={[
          { value: "all", label: `Everything left, ${money(left)}` },
          { value: "part", label: "Part of it", description: "A damaged item, the shipping, one item of several" },
        ]}
      />
      {how === "part" && (
        <TextField
          label="Amount to refund"
          prefix="$"
          suffix="CAD"
          inputMode="decimal"
          placeholder="0.00"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          error={amountError}
          hint={`Up to ${money(left)}`}
          autoFocus
        />
      )}
      <CheckboxField
        label="Put the items back on sale"
        description={
          completes
            ? shipped(order)
              ? "This order has shipped: tick only if the items came back and can be sold again."
              : "Adds the units back to the shop's stock (and to Square's count for Square items), so they can sell again."
            : "Only with the refund that completes the order."
        }
        checked={completes && restock}
        disabled={!completes}
        onChange={(e) => setRestock(e.target.checked)}
      />
      <p className="ui-muted ui-sm">
        The money goes back through {provider}, and the buyer gets the refund email. A refund can't be undone.
      </p>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}

function CancelDialog({
  order,
  provider,
  onClose,
  onDone,
}: {
  order: RefundableOrder;
  provider: string;
  onClose: () => void;
  onDone: (res: RefundAnswer) => void;
}) {
  const [key] = useState(newKey);
  const [restock, setRestock] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unpaid = order.status === "pending";
  const left = leftToRefund(order);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<RefundAnswer>(`/admin/orders/${order.id}/cancel`, {
        method: "POST",
        body: JSON.stringify(unpaid ? {} : { restock, requestKey: key }),
      });
      onDone(res);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={`Cancel order #${order.id}?`}
      confirmLabel={unpaid ? "Cancel order" : `Cancel and refund ${money(left)}`}
      cancelLabel="Keep the order"
      danger
      busy={busy}
      onCancel={busy ? () => undefined : onClose}
      onConfirm={confirm}
      message={
        <>
          {unpaid ? (
            <p>
              This checkout was never paid. Cancelling it ends it now, so its items are free for other shoppers straight away. Nobody is
              charged or emailed.
            </p>
          ) : (
            <>
              <p>
                This refunds <b>{money(left)}</b> through {provider} and emails {order.billing_email} that the order was cancelled and
                refunded. It can't be undone.
              </p>
              <CheckboxField
                label="Put the items back on sale"
                description="Adds the units back to the shop's stock (and to Square's count for Square items)."
                checked={restock}
                onChange={(e) => setRestock(e.target.checked)}
              />
            </>
          )}
          {error && (
            <p className="ui-error" role="alert">
              {error}
            </p>
          )}
        </>
      }
    />
  );
}
