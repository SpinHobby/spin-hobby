import { Link } from "react-router-dom";
import { ScrollRow } from "../../components/layout/ScrollRow";
import { freeShippingLabel, offersFreeShipping } from "../storeConfig";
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
          {offersFreeShipping() && <li>Free shipping over {freeShippingLabel()}</li>}
          <li>Ships from Calgary</li>
          <li>
            <Link to="/events">Events</Link>
          </li>
        </ul>
      </ScrollRow>
    </div>
  );
}
