import { useState } from "react";
import { Button, CheckboxField, ConfirmDialog, Dialog, RadioGroup, TextField } from "../../components";
import { api } from "../../lib/api";
import { money } from "../format";
import type { Order } from "../types";
import { dollarsToCents } from "./dollars";
import { can } from "./orderStage";
import { chargeMayHaveMoved, needsPerson, providerName, stockWasShort } from "./orderPayment";
import { UnansweredCancelWords } from "./PaymentWords";
import { voidLabelWords, type Label } from "./shippingLabel";

/**
 * The order drawer's Refund and Cancel order buttons (behind the `orderRefundTools` flag), each with its own dialog:
 *  - Refund: everything left or part of it (never more than is left, which it shows), and for the refund that completes the order a
 *    choice to put the items back on sale (ticked when the order has not shipped and its stock was there). Owner only, as on the server.
 *  - Cancel order: an unpaid checkout is let go at once (staff); a paid order that has not shipped is refunded in full, restocked and
 *    the buyer emailed (owner). A shipped order has no Cancel: refund it instead.
 *  - Put items back on sale: for a fully refunded order whose items did not go back with the refund (left unticked, or Square
 *    refused its half), owner only; never for a refund from before these tools, whose items may have gone back by hand long ago.
 * Which of them show is the server's answer for the order (its `actions`, orderStage.ts): none on a cancelled or fully refunded order
 * but Put items back on sale, and the owner-only ones show disabled for staff.
 * A label already bought for a parcel that has not left (`label`) is not refunded with the order: the dialogs and the message afterwards
 * say so, and the drawer then stays open on the label instead of closing.
 * Each dialog keeps its request key until the server says how that request ended, so a double press or a retry never refunds twice (POST
 * /admin/orders/:id/refund, /cancel and /restock, spin-hobby-server OrderRefundsService; useRefundRequest).
 */

/** The admin's order with what the server says was refunded so far, and when its items went back on sale. */
type RefundableOrder = Order & {
  refunded_cents?: number;
  restocked_at?: string | null;
  provider_payment_id?: string | null;
};

interface RefundAnswer {
  status: Order["status"];
  customerEmailed?: boolean;
  /** What this refund itself gave back; `refundedCents` is everything so far. */
  amountCents?: number;
  refundedCents?: number;
  remainingCents?: number;
  restocked?: boolean;
  /** Some of its units went to paid orders that were waiting for them, and `onSale` of them on sale (an older server never says). */
  unitsWent?: { toOrders: { orderId: number; quantity: number }[]; onSale: number };
  restockError?: string;
  /** The items only a person can count, so trying again never puts them back; `othersBack` once nothing else is left to try. */
  handCount?: { items: string[]; othersBack: boolean };
  replayed?: boolean;
}

const shipped = (o: Order) => o.status === "shipped" || !!o.shipped_at;
/** What is left to refund, in cents. */
const leftToRefund = (o: RefundableOrder) => Math.max(o.total_cents - (o.refunded_cents ?? 0), 0);
const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
/** What the restock choice says when the stock check flagged the order: the server never adds a hand-entered unit the order didn't get. */
const SHORT_RESTOCK =
  "The stock check says some of its units may have been gone already when it was paid: tick only if you still have them. A unit the shop's own stock never gave this order is not added.";
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
/** Where the money goes back: a local copy's test payment (no payment keys) moved no money, so its refund moves none either. */
const via = (o: RefundableOrder) =>
  o.provider_payment_id === `test-${o.id}` ? "a test payment (no money moved)" : o.provider === "square" ? "Square" : "PayPal";

const codeOf = (e: unknown) => (e as { payload?: { code?: string } } | null)?.payload?.code;
/** An earlier refund had gone through, so this one was not made: the message names its amount, and what is left has changed. */
const wasEarlier = (e: unknown) => codeOf(e) === "EARLIER_REFUND_COMPLETED";

/**
 * Sends a dialog's refund or cancel with its request key. The key changes only once the server says how the request it stands for
 * ended: refused for certain (no money moved, so this press is sent once more as a new request), or refunded earlier (told to staff,
 * who decide again). After a lost answer or an unconfirmed refund it stays the same, or the next press could refund twice.
 */
function useRefundRequest(path: string) {
  const [key, setKey] = useState(newKey);
  const post = (body: object, requestKey: string) =>
    api<RefundAnswer>(path, { method: "POST", body: JSON.stringify({ ...body, requestKey }) });
  return async (body: object) => {
    try {
      return await post(body, key);
    } catch (e) {
      const refused = codeOf(e) === "REFUND_REFUSED";
      if (!refused && !wasEarlier(e)) throw e;
      const next = newKey();
      setKey(next);
      if (!refused) throw e;
      return post(body, next);
    }
  };
}

const unitCount = (n: number) => `${n} unit${n === 1 ? "" : "s"}`;
/** Where the units went when some went to waiting orders, one part for each order and one for those on sale; null when none did. */
function unitsWentParts({ unitsWent }: RefundAnswer) {
  if (!unitsWent) return null;
  const parts = unitsWent.toOrders.map(
    ({ orderId, quantity }) => `${unitCount(quantity)} went to order #${orderId}, which was waiting for ${quantity === 1 ? "it" : "them"}`,
  );
  if (unitsWent.onSale > 0) parts.push(`${unitCount(unitsWent.onSale)} back on sale`);
  return parts;
}

/** The items staff have to count themselves; null when there are none. */
const countByHand = ({ handCount }: RefundAnswer) =>
  handCount?.items.length ? `count by hand in Square or Admin > Products: ${handCount.items.join(", ")}` : null;
const OTHERS_BACK = "any other items are back on sale";

/** The flash after a refund or cancel: what happened to the money, the stock and the email. */
function outcome(res: RefundAnswer, what: string, label: Label | null) {
  const parts = [what];
  if (res.amountCents) parts.push(`${money(res.amountCents)} refunded`);
  if (res.replayed) parts.push("already done, nothing refunded twice");
  const went = unitsWentParts(res);
  if (went) parts.push(...went);
  else if (res.restocked) parts.push("items back on sale");
  const byHand = countByHand(res);
  if (byHand && res.handCount?.othersBack) {
    if (!went) parts.push(OTHERS_BACK);
  } else if (res.restockError)
    parts.push(
      `${went ? "Square's count is NOT back" : "our own stock is back, Square's count is NOT"} (${res.restockError}); press "Put items back on sale" to try ${byHand ? "Square " : ""}again`,
    );
  if (byHand) parts.push(byHand);
  if (!res.replayed) parts.push(res.customerEmailed ? "customer emailed" : "no email sent (check the email settings)");
  if (label) parts.push(voidLabelWords(label));
  return parts.join(" · ");
}

/** The flash after Put items back on sale. */
function restockOutcome(res: RefundAnswer, orderId: number) {
  const went = unitsWentParts(res);
  const byHand = countByHand(res);
  if (byHand && res.handCount?.othersBack) return `Order #${orderId}: ${[...(went ?? [OTHERS_BACK]), byHand].join(" · ")}`;
  const failed = `(${res.restockError ?? "unknown error"}). ${byHand ? `Try Square again later, and ${byHand}` : "Try again later."}`;
  if (!went) return res.restocked ? `Order #${orderId}'s items are back on sale` : `Our own stock is back; Square's count is NOT ${failed}`;
  if (!res.restocked) went.push(`Square's count is NOT back ${failed}`);
  return `Order #${orderId}: ${went.join(" · ")}`;
}

export function OrderMoneyActions({
  order,
  label = null,
  isOwner,
  disabled,
  flash,
  update,
  onClose,
}: {
  order: RefundableOrder;
  /** Its shipping label, while the parcel has not left (unusedLabel in shippingLabel.ts). */
  label?: Label | null;
  isOwner: boolean;
  /** Another action in the drawer is busy. */
  disabled: boolean;
  flash: (message: string) => void;
  update: (patch: Partial<RefundableOrder>) => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState<"" | "refund" | "cancel" | "restock">("");
  const canRefund = can(order, "refund");
  const unpaid = order.status === "pending";
  const canCancel = can(order, "cancel");
  const ownerOnly = !unpaid && !isOwner;
  const canRestock = can(order, "restock") && isOwner;
  const provider = via(order);

  return (
    <div className="ad-row-gap">
      {canRefund && (
        <Button
          variant="danger"
          onClick={() => setOpen("refund")}
          disabled={!isOwner || disabled}
          title={!isOwner ? "Only the owner can issue refunds" : undefined}
        >
          Refund
        </Button>
      )}
      {canRestock && (
        <Button variant="ghost" onClick={() => setOpen("restock")} disabled={disabled}>
          Put items back on sale
        </Button>
      )}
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
          label={label}
          provider={provider}
          reread={() => update({})}
          onClose={() => setOpen("")}
          onDone={(res) => {
            update({ status: res.status, refunded_cents: res.refundedCents ?? order.refunded_cents });
            // a partly refunded order still ships, with its label
            const stranded = res.status === "refunded" ? label : null;
            flash(outcome(res, `Refund issued via ${provider}`, stranded));
            if (res.restocked) update({ restocked_at: new Date().toISOString() });
            setOpen("");
            if (!stranded) onClose();
          }}
        />
      )}
      {open === "restock" && (
        <RestockDialog
          order={order}
          onClose={() => setOpen("")}
          onDone={(res) => {
            if (res.restocked) update({ restocked_at: new Date().toISOString() });
            flash(restockOutcome(res, order.id));
            setOpen("");
          }}
        />
      )}
      {open === "cancel" && (
        <CancelDialog
          order={order}
          label={label}
          provider={provider}
          reread={() => update({})}
          onClose={() => setOpen("")}
          onDone={(res) => {
            update({ status: res.status, refunded_cents: res.refundedCents ?? order.refunded_cents });
            flash(
              unpaid
                ? `Order #${order.id} cancelled · its items are free for other shoppers${
                    needsPerson(order)
                      ? ` · its payment still has to be settled in ${providerName(order)}`
                      : chargeMayHaveMoved(order)
                        ? " · a payment that still arrives is recorded on it and the shop is emailed"
                        : ""
                  }`
                : outcome(res, `Order #${order.id} cancelled and refunded`, label),
            );
            setOpen("");
            if (!label) onClose();
          }}
        />
      )}
    </div>
  );
}

function RefundDialog({
  order,
  label,
  provider,
  reread,
  onClose,
  onDone,
}: {
  order: RefundableOrder;
  label: Label | null;
  provider: string;
  /** Reads the order again, for what is left to refund. */
  reread: () => void;
  onClose: () => void;
  onDone: (res: RefundAnswer) => void;
}) {
  const left = leftToRefund(order);
  const refunded = order.refunded_cents ?? 0;
  const send = useRefundRequest(`/admin/orders/${order.id}/refund`);
  const [how, setHow] = useState<"all" | "part">("all");
  const [amountText, setAmountText] = useState("");
  const [restock, setRestock] = useState(!shipped(order) && !stockWasShort(order));
  /** The last try's answer may have been lost, so it may have refunded: after this window the order is read again for what is left. */
  const [unanswered, setUnanswered] = useState(false);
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
      // always the amount on the button: if what is left changed meanwhile, the server refuses rather than refund a different sum
      onDone(await send({ amountCents: amount, restock: completes && restock }));
    } catch (e) {
      setError(errMsg(e));
      setUnanswered(!codeOf(e));
      if (wasEarlier(e)) {
        // what was typed was meant before that refund was known: staff type the next amount anew
        setAmountText("");
        reread();
      }
      setBusy(false);
    }
  };

  const close = () => {
    if (unanswered) reread();
    onClose();
  };

  return (
    <Dialog
      title={`Refund order #${order.id}`}
      onClose={busy ? () => undefined : close}
      dismissable={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Don't refund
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
              : stockWasShort(order)
                ? SHORT_RESTOCK
                : "Adds the units back to the shop's stock (and to Square's count for Square items), so they can sell again."
            : "Only with the refund that completes the order."
        }
        checked={completes && restock}
        disabled={!completes}
        onChange={(e) => setRestock(e.target.checked)}
      />
      {label && completes && <p style={{ margin: 0 }}>{voidLabelWords(label)}.</p>}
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
  label,
  provider,
  reread,
  onClose,
  onDone,
}: {
  order: RefundableOrder;
  label: Label | null;
  provider: string;
  /** Reads the order again, for what is left to refund. */
  reread: () => void;
  onClose: () => void;
  onDone: (res: RefundAnswer) => void;
}) {
  const send = useRefundRequest(`/admin/orders/${order.id}/cancel`);
  const [restock, setRestock] = useState(!stockWasShort(order));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unpaid = order.status === "pending";
  const left = leftToRefund(order);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(await send(unpaid ? {} : { restock }));
    } catch (e) {
      setError(errMsg(e));
      if (wasEarlier(e)) reread();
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
          {unpaid && chargeMayHaveMoved(order) ? (
            // its charge was asked for and never answered: nobody knows whether money moved (orderPayment.ts)
            <UnansweredCancelWords o={order} />
          ) : unpaid ? (
            <p>
              This checkout was never paid. Cancelling it ends it now, so its items are free for other shoppers straight away. Nobody is
              charged or emailed.
            </p>
          ) : (
            <>
              <p>
                This refunds <b>{money(left)}</b> through {provider}
                {order.billing_email ? (
                  <> and emails {order.billing_email} that the order was cancelled and refunded.</>
                ) : (
                  <>. The order has no email address, so the buyer is not told.</>
                )}{" "}
                It can't be undone.
              </p>
              {label && <p style={{ margin: 0 }}>{voidLabelWords(label)}.</p>}
              <CheckboxField
                label="Put the items back on sale"
                description={
                  stockWasShort(order) ? SHORT_RESTOCK : "Adds the units back to the shop's stock (and to Square's count for Square items)."
                }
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

/** The drawer's "Refunded so far" line under the total, once anything has been refunded. */
export function RefundedSoFar({ order }: { order: RefundableOrder }) {
  const refunded = order.refunded_cents ?? 0;
  if (refunded <= 0) return null;
  return (
    // the same row as the drawer's Shipping and Tax lines above it
    <div className="ad-between ad-text2" style={{ paddingTop: 6, fontSize: 13.5 }}>
      <span>Refunded so far</span>
      <span>−{money(refunded)}</span>
    </div>
  );
}

function RestockDialog({ order, onClose, onDone }: { order: RefundableOrder; onClose: () => void; onDone: (res: RefundAnswer) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const units = (order.order_items ?? []).reduce((n, it) => n + it.quantity, 0);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(await api<RefundAnswer>(`/admin/orders/${order.id}/restock`, { method: "POST" }));
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={`Put order #${order.id}'s items back on sale?`}
      confirmLabel="Put back on sale"
      cancelLabel="Not now"
      busy={busy}
      onCancel={busy ? () => undefined : onClose}
      onConfirm={confirm}
      message={
        <>
          <p>
            This order was refunded but its items did not go back on sale. This adds {units === 1 ? "its unit" : `its ${units} units`} back
            to the shop's stock (and to Square's count for Square items), so they can sell again. Only do this if you still have
            {units === 1 ? " it" : " them"}:
          </p>
          {stockWasShort(order) && (
            <p>
              The stock check says some of its units may have been gone already when it was paid. A unit the shop's own stock never gave
              this order is not added.
            </p>
          )}
          <ul>
            {(order.order_items ?? []).map((it) => (
              <li key={it.id}>
                {it.name} × {it.quantity}
              </li>
            ))}
          </ul>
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
