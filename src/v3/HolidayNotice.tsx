import { ShopIcon } from "../components/shop/Icons";
import { christmasOutlook, SHOP_CHOICES, type DeliveryChoice } from "./holidayDelivery";
import "./holidayNotice.scss";

/**
 * "Christmas gift?": whether an in-stock order placed today arrives before Christmas, and if only Express does, saying so. Shown from
 * December 1 to 24 beside the delivery estimate (product page, cart, checkout's delivery options); renders nothing the rest of the year
 * or when the answer isn't known. Behind the holidayNotice flag: callers check isOn("holidayNotice").
 *
 * `where` picks the wording: the product page and cart don't know the address yet, so they speak of the shop's Standard and Express
 * in Canada; checkout names its own options (`choices`, cheapest first, from checkoutChoices).
 */
export function HolidayNotice({ where, choices = SHOP_CHOICES }: { where: "product" | "cart" | "checkout"; choices?: DeliveryChoice[] }) {
  const outlook = christmasOutlook(choices);
  if (!outlook) return null;
  const checkout = where === "checkout";
  let text: string;
  if (outlook.kind === "in-time")
    text = checkout
      ? `${outlook.choice} should get it to you before Christmas.`
      : "Order today and it should arrive in Canada before Christmas, even with standard shipping.";
  else if (outlook.kind === "choose")
    text = checkout
      ? `${outlook.cheapest} ${outlook.cheapestLate ? "arrives" : "may arrive"} after Christmas. Choose ${outlook.choice} above to get it there by December 24.`
      : `Standard shipping ${outlook.cheapestLate ? "arrives" : "may arrive"} after Christmas. Choose Express at checkout and it should arrive in Canada by December 24.`;
  else if (outlook.kind === "maybe")
    text = checkout
      ? `${outlook.choice} might just make it by Christmas Eve, but we can't promise it.`
      : `${outlook.choice} might just make it to Canadian addresses by Christmas Eve, but we can't promise it.`;
  else
    text = checkout
      ? "This order arrives after Christmas, even with the fastest option. Sorry we can't get it there in time!"
      : "Orders placed today arrive after Christmas, even with Express. Sorry we can't get it there in time!";
  return (
    <p className={`holiday-notice holiday-notice--${outlook.kind}`}>
      <ShopIcon name="gift" size={16} />
      <span>
        <b>Christmas gift?</b> {text}
      </span>
    </p>
  );
}
