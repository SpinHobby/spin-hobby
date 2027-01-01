import { Link } from "react-router-dom";
import { ScrollRow } from "../../components/layout/ScrollRow";
import { offersFreeShipping } from "../format";
import { freeShippingLabel } from "../storeConfig";
import "./ShopFacts.scss";

/**
 * Four facts about the shop on the one line above the phone header (flag "phoneHeader"). They are wider than a phone, so the shopper
 * moves the line sideways, by finger or with the arrow keys; it never moves by itself.
 */
export function ShopFacts() {
  return (
    <div className="sf-facts">
      <ScrollRow className="sf-facts__track" label="Shopping with us">
        <ul>
          <li>100% authentic</li>
          <li>{offersFreeShipping() ? `Free shipping over ${freeShippingLabel()}` : "Tracked shipping"}</li>
          <li>Ships from Calgary</li>
          <li>
            <Link to="/events">Events</Link>
          </li>
        </ul>
      </ScrollRow>
    </div>
  );
}
