import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Form, SelectField, TextField } from "../../components";
import { api, getSession } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { UsDutiesNote } from "../checkout/CheckoutTruth";
import { formatPostal } from "../checkout/formatInput";
import { holdAccount, withHold } from "../checkout/ownHold";
import { price, type Currency } from "../format";
import { checkoutChoices, type DeliveryChoice } from "../holidayDelivery";
import { useLocalState } from "../hooks";
import { estimateRequest, NO_PLACE, placeProblem, regionChoices, type ShippingPlace } from "./shippingPlace";

/** The parts of POST /cart/quote's answer an estimate shows. */
interface Estimate {
  /** The items that can be bought; the others are in `warnings`. */
  lines: { isPreorder: boolean }[];
  warnings: { message: string }[];
  /** Cheapest first, with the free-shipping rule applied (older APIs send none). */
  shippingOptions?: { id: string; carrier: string; service: string; cents: number; days: number | null }[];
  /** Couriers' live rates (true) or the shop's flat prices (false). */
  shippingLive?: boolean;
}

/**
 * Asks for the price checkout would show for these items and this place. With the tab's own proof (checkout/ownHold.ts), so a shopper
 * who started checkout and came back isn't told that the piece they hold is sold out; as at checkout, whatever the tab kept for
 * another account is forgotten first.
 */
function askEstimate(request: string) {
  holdAccount(getSession()?.user.email.toLowerCase() ?? "");
  return api<Estimate>("/cart/quote", { method: "POST", body: withHold(request) });
}

/** The form behind "Estimate shipping" (ShippingEstimate.tsx). Nothing is asked of the server until its button is pressed. */
export function ShippingEstimateForm({
  items,
  currency,
  besideCart,
}: {
  items: { variationId: string; quantity: number }[];
  currency: Currency;
  besideCart?: boolean;
}) {
  // kept on this device only, for the next item
  const [place, setPlace] = useLocalState<ShippingPlace>("spinhobby-shipping-place", NO_PLACE);
  const [showProblem, setShowProblem] = useState(false);
  const estimate = useMutation({ mutationFn: askEstimate });
  const request = JSON.stringify(estimateRequest(items, place));
  const problem = placeProblem(place);
  const errorOn = (field: "postalCode" | "province") => (showProblem && problem?.field === field ? problem.message : null);
  const canada = place.country === "CA";
  const regions = regionChoices(place);

  const submit = () => {
    setShowProblem(!!problem);
    if (!problem) estimate.mutate(request);
  };

  return (
    <div className="sf-estimate__form">
      <Form
        onSubmit={submit}
        actions={
          <Button type="submit" variant="ghost" loading={estimate.isPending}>
            Get estimate
          </Button>
        }
      >
        <SelectField
          label="Country"
          autoComplete="shipping country"
          options={[
            { value: "CA", label: "Canada" },
            { value: "US", label: "United States" },
          ]}
          value={place.country}
          onChange={(e) => {
            // a code of one country is never one of the other: start again, with no complaint before anything is typed
            setPlace({ country: e.target.value as ShippingPlace["country"], province: "", postalCode: "" });
            setShowProblem(false);
          }}
        />
        <TextField
          label={canada ? "Postal code" : "ZIP code"}
          autoComplete="shipping postal-code"
          autoCapitalize="characters"
          inputMode={canada ? "text" : "numeric"}
          placeholder={canada ? "A1A 1A1" : "12345"}
          value={place.postalCode}
          onChange={(e) => setPlace({ ...place, postalCode: formatPostal(e.target.value, place.country) })}
          error={errorOn("postalCode")}
        />
        {regions.length > 0 && (
          <SelectField
            label={canada ? "Territory" : "State"}
            autoComplete="shipping address-level1"
            placeholder={canada ? "Choose a territory" : "Choose a state"}
            options={regions.map(([value, label]) => ({ value, label }))}
            value={place.province}
            onChange={(e) => setPlace({ ...place, province: e.target.value })}
            error={errorOn("province")}
          />
        )}
      </Form>
      {/* on the page from the start and empty, so each answer put into it is announced */}
      <div className="sf-estimate__answer" role="status">
        {estimate.isIdle || estimate.isPending ? null : estimate.variables !== request ? (
          <p>Something changed since that estimate. Get a new one.</p>
        ) : estimate.isError ? (
          <p>Shipping couldn't be estimated. {errorMessage(estimate.error)}</p>
        ) : (
          <EstimateAnswer estimate={estimate.data} place={place} currency={currency} besideCart={besideCart} />
        )}
      </div>
    </div>
  );
}

/** "3 business days", "5–7 business days", or nothing when the courier doesn't say. */
function transitLabel({ transitMinDays: min, transitMaxDays: max }: DeliveryChoice) {
  if (min === null) return null;
  return min === max ? `${min} business day${min === 1 ? "" : "s"}` : `${min}–${max} business days`;
}

function EstimateAnswer({
  estimate,
  place,
  currency,
  besideCart,
}: {
  estimate: Estimate;
  place: ShippingPlace;
  currency: Currency;
  besideCart?: boolean;
}) {
  const options = estimate.shippingOptions ?? [];
  const cheapest = options[0];
  const canada = place.country === "CA";
  // two variations of one product can carry the same words, so the place in the list is the key
  const warnings = estimate.warnings.map((w, i) => <p key={i}>{w.message}</p>);
  // nothing here can be bought: the prices that came with it are for an empty parcel
  if (!estimate.lines.length) return <>{warnings}</>;
  if (!cheapest)
    return (
      <>
        {warnings}
        <p>Shipping can't be estimated right now. You'll see the price at checkout, before you pay.</p>
      </>
    );
  const choices = checkoutChoices(options, place.country);
  // a price in US dollars already carries its own "≈"
  const about = currency === "USD" ? "" : "About ";
  return (
    <>
      {warnings}
      <p className="sf-estimate__price">
        {cheapest.cents === 0
          ? `Shipping to ${place.postalCode} is free`
          : `${about}${price(cheapest.cents, currency)} to ${place.postalCode}`}
      </p>
      {/* the page's free-shipping line counts the whole cart, so the two can differ; nothing ships for less than free */}
      {besideCart && cheapest.cents > 0 && <p>This price is for this item alone. Your cart may ship for less.</p>}
      <ul>
        {options.map((o, i) => {
          const transit = transitLabel(choices[i]);
          return (
            <li key={o.id}>
              <span>
                {choices[i].name}
                {transit && <small>{transit}</small>}
              </span>
              <b>{o.cents === 0 ? "Free" : price(o.cents, currency)}</b>
            </li>
          );
        })}
      </ul>
      {!estimate.shippingLive && <p>These are the shop's flat shipping prices.</p>}
      {estimate.lines.some((l) => l.isPreorder) && <p>Pre-orders ship once they are released.</p>}
      {canada ? <p>Taxes are added at checkout.</p> : <UsDutiesNote />}
      {currency === "USD" && <p>You're charged in Canadian dollars.</p>}
    </>
  );
}
