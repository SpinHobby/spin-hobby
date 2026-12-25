import { lazy, Suspense, useId, useState } from "react";
import { Collapse } from "../../components/layout/Collapse";
import { ShopIcon } from "../../components/shop/Icons";
import type { Currency } from "../format";
import "./shippingEstimate.scss";

// most shoppers never open it, so the form's code is fetched when one does
const ShippingEstimateForm = lazy(() => import("./ShippingEstimateForm").then((m) => ({ default: m.ShippingEstimateForm })));

/**
 * "Estimate shipping" in the cart drawer and on a product page (flag shippingEstimate): opens a small form that prices these items to
 * a postal code, before checkout.
 */
export function ShippingEstimate({
  label = "Estimate shipping",
  items,
  currency,
  besideCart,
}: {
  label?: string;
  items: { variationId: string; quantity: number }[];
  currency: Currency;
  /** The shopper has a cart that this estimate leaves out. */
  besideCart?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const formId = useId();
  return (
    <div className="sf-estimate">
      <button
        type="button"
        className="sf-link sf-estimate__toggle"
        aria-expanded={open}
        aria-controls={formId}
        onClick={() => setOpen((o) => !o)}
      >
        <ShopIcon name="truck" size={17} /> {label}
      </button>
      <Collapse open={open} id={formId}>
        <Suspense fallback={null}>
          <ShippingEstimateForm items={items} currency={currency} besideCart={besideCart} />
        </Suspense>
      </Collapse>
    </div>
  );
}
