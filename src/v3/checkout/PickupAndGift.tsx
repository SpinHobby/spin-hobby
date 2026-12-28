// Local pickup in Calgary and the gift note at checkout, behind the localPickup flag (src/features.ts). Checkout.tsx only hooks
// these in; the server prices pickup (free, Alberta tax) and refuses it unless its own switch is on and the owner's instructions
// are set, which is also when /checkout/config sends `pickupInstructions`.
import { useId } from "react";
import { Field } from "./Field";
import { fieldId } from "./fields";
import { GIFT_MESSAGE_MAX, giftOffered, type Delivery, type Gift } from "./pickup";
import "./pickupAndGift.scss";

/** "Ship it" or "Pick up in Calgary": shown only while pickup is offered. A cart with a pre-order can only be shipped. */
export function DeliveryChoice({
  offer,
  delivery,
  onChange,
  hasPreorder,
}: {
  offer: string | null;
  delivery: Delivery;
  onChange: (d: Delivery) => void;
  hasPreorder: boolean;
}) {
  if (!offer) return null;
  const pickup = delivery === "pickup" && !hasPreorder;
  return (
    <>
      <div className="co-methods co-delivery" role="radiogroup" aria-label="Ship or pick up">
        <label className={`co-method ${!pickup ? "is-active" : ""}`}>
          <input type="radio" name="delivery" checked={!pickup} onChange={() => onChange("ship")} />
          <span className="co-method__main">
            <b>Ship it to me</b>
            <span>Tracked, across Canada and the US</span>
          </span>
        </label>
        <label className={`co-method ${pickup ? "is-active" : ""} ${hasPreorder ? "is-disabled" : ""}`}>
          <input type="radio" name="delivery" checked={pickup} disabled={hasPreorder} onChange={() => onChange("pickup")} />
          <span className="co-method__main">
            <b>Pick up in Calgary</b>
            <span>{hasPreorder ? "Not for pre-orders: they ship on release" : "No shipping address needed"}</span>
          </span>
          <b className="co-method__price">Free</b>
        </label>
      </div>
      {pickup && <PickupInstructions text={offer} />}
    </>
  );
}

/** The owner's instructions (where, when, what to bring), as they wrote them. */
export function PickupInstructions({ text }: { text: string }) {
  return (
    <div className="co-pickup">
      <b>How pickup works</b>
      <p>{text}</p>
    </div>
  );
}

/** Who collects a pickup order: first and last name (the phone is in the Contact section, and required for pickup). */
export function PickupContact({
  value,
  onChange,
  errors,
  onBlur,
}: {
  value: { firstName: string; lastName: string };
  onChange: (patch: { firstName?: string; lastName?: string }) => void;
  errors: (k: "firstName" | "lastName") => string | undefined;
  onBlur: (k: "firstName" | "lastName") => void;
}) {
  const field = (k: "firstName" | "lastName", label: string, autoComplete: string) => (
    <Field id={fieldId("shipping", k)} label={label} className="co-c3" error={errors(k)} required>
      <input
        className="sh-input"
        value={value[k]}
        onChange={(e) => onChange({ [k]: e.target.value })}
        onBlur={() => onBlur(k)}
        autoComplete={autoComplete}
      />
    </Field>
  );
  return (
    <div className="co-fields">
      {field("firstName", "First name", "given-name")}
      {field("lastName", "Last name", "family-name")}
      <p className="co-note co-c6">
        Whoever picks it up brings the order number and this name. We'll text or call this phone if we need to.
      </p>
    </div>
  );
}

/**
 * The gift choices, each on its own: an optional note printed on the packing slip that goes in the box (plain text, up to 200
 * characters), and "this is a gift", which keeps the receipt and prices out of the box.
 */
export function GiftFields({ value, onChange }: { value: Gift; onChange: (g: Gift) => void }) {
  const id = useId();
  if (!giftOffered()) return null;
  const left = GIFT_MESSAGE_MAX - value.message.length;
  return (
    <div className="co-gift">
      <label className="co-check">
        <input type="checkbox" checked={value.isGift} onChange={(e) => onChange({ ...value, isGift: e.target.checked })} />
        <span>This is a gift: leave the receipt and prices out of the box</span>
      </label>
      <label className="co-field">
        <span>
          Gift note (optional)
          <span className="co-gift__count" id={`${id}-count`}>
            {value.message.length}/{GIFT_MESSAGE_MAX}
          </span>
        </span>
        <textarea
          className="sh-input"
          rows={3}
          maxLength={GIFT_MESSAGE_MAX}
          value={value.message}
          onChange={(e) => onChange({ ...value, message: e.target.value })}
          placeholder="Happy holidays! Love, Aki"
          aria-describedby={`${id}-count ${id}-help`}
        />
        <span className="co-note" id={`${id}-help`}>
          Printed on the packing slip that goes in the box.
        </span>
        {/* read out near the limit only (twice at most), never on every keystroke */}
        <span className="sh-visually-hidden" aria-live="polite">
          {left <= 0 ? `You've reached ${GIFT_MESSAGE_MAX} characters` : left <= 20 ? "Fewer than 20 characters left" : ""}
        </span>
      </label>
    </div>
  );
}

/** The confirmation page's pickup wording: no tracking, we email when it's ready, and the instructions again. */
export function PickupConfirmation({ instructions, email }: { instructions: string; email: string }) {
  return (
    <>
      <p>
        You're picking this up in Calgary. We'll email <b>{email || "you"}</b> as soon as it's ready to collect.
      </p>
      {instructions && <PickupInstructions text={instructions} />}
    </>
  );
}
