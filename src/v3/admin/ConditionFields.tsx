import { BOX_CONDITIONS, PRODUCT_CONDITIONS, type SaidConditions } from "../productConditions";

const LISTS = [
  { key: "condition", label: "Condition", options: PRODUCT_CONDITIONS },
  { key: "boxCondition", label: "Box condition", options: BOX_CONDITIONS },
] as const;

type Conditions = Record<(typeof LISTS)[number]["key"], string>;

/**
 * The two selects for an item's condition and its box's (blank: not said, and then the shop says nothing about it). A word in `said` that is
 * not one of the choices is shown beside an empty one, for staff to choose what it means.
 */
export function ConditionFields({
  onChange,
  said = {},
  ...values
}: Conditions & { said?: SaidConditions; onChange: (picked: Partial<Conditions>) => void }) {
  return (
    <>
      {LISTS.map(({ key, label, options }) => (
        <label key={key} className="ad-field">
          <span className="ad-field__top">
            {label} <small>optional</small>
          </span>
          <select className="sh-input" value={values[key]} onChange={(e) => onChange({ [key]: e.target.value })}>
            <option value="">Not said</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {!values[key] && said[key] && !options.some((o) => o.value === said[key]) && (
            <small className="ad-muted">Gleamshelf says: {said[key]}</small>
          )}
        </label>
      ))}
    </>
  );
}

/** Staff's word that the photos show the very box the buyer gets: a row of its own in the product drawer's grid. */
export function BoxPhotosCheck({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div style={{ gridColumn: "1 / -1" }}>
      <label className="ad-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> The photos show the actual box the buyer
        gets
      </label>
      <small className="ad-muted ad-sm">
        Shoppers read this under the photos while the box is Sealed and one is in stock. Untick it when a different one comes in.
      </small>
    </div>
  );
}
