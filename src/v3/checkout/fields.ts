import { prefersReducedMotion } from "../../components/hooks";

/** A checkout field that holds up the payment: the id of its box, and its name as the shopper reads it. */
export interface FieldProblem {
  id: string;
  label: string;
}

/** The id of a checkout field's box: `part` is "contact", "shipping" or "billing". */
export const fieldId = (part: string, name: string) => `co-${part}-${name}`;

/** Brings a field into view with its label and error, and puts the keyboard in it. No gliding for people who ask for less motion. */
export function goToField(id: string) {
  const box = document.getElementById(id);
  if (!box) return;
  (box.closest(".co-field") ?? box).scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  box.focus({ preventScroll: true });
}
