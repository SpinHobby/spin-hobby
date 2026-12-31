import { noPrice } from "../components/shop/priceOnRequest";
import { normalizeStatus } from "./format";
import type { Product } from "./types";

/**
 * The conditions an item, and its box, can be in, with their words: the same for a figure, a plush or a card. To add one, add it here, in the
 * server's product-condition.ts (which refuses any other value) and in src/seo/condition.js (what search engines are told).
 */
export const PRODUCT_CONDITIONS = [
  { value: "new", label: "New" },
  { value: "like_new", label: "Like new" },
  { value: "used", label: "Used" },
  { value: "damaged", label: "Damaged" },
];
export const BOX_CONDITIONS = [
  { value: "sealed", label: "Sealed" },
  { value: "opened", label: "Opened" },
  { value: "damaged", label: "Damaged" },
  { value: "no_box", label: "No box" },
];

/** What Gleamshelf says about a draft's item and its box: a value of the lists above, or a word of its own ("Minor wear"); none when it did not say. */
export interface SaidConditions {
  condition?: string | null;
  boxCondition?: string | null;
}
const known = (list: typeof PRODUCT_CONDITIONS, value: string | null | undefined) => list.find((c) => c.value === value)?.value ?? "";
/** Gleamshelf's conditions as a start for the two fields: only the shop's own values, never a guess at another word. */
export const conditionsFrom = (said: SaidConditions) => ({
  condition: known(PRODUCT_CONDITIONS, said.condition),
  boxCondition: known(BOX_CONDITIONS, said.boxCondition),
});

const words = (list: typeof PRODUCT_CONDITIONS, value: string | null | undefined) => list.find((c) => c.value === value)?.label ?? "";

/** The rows of a product page's details; one with no value (or one this version has no words for) is blank, and so not shown. */
export const conditionRows = (p: Pick<Product, "condition" | "boxCondition">): [string, string][] => [
  ["Condition", words(PRODUCT_CONDITIONS, p.condition)],
  ["Box condition", words(BOX_CONDITIONS, p.boxCondition)],
];

/**
 * Whether a product page may promise that its photos show the very box the buyer gets: staff ticked it, the box is sealed, and the one in
 * the photos is the one in stock. With two there is no telling which is sent, and a pre-order has not arrived.
 */
export const showsActualBox = (
  p: Pick<Product, "images" | "photosShowBox" | "boxCondition" | "stockCount" | "status" | "priceCents">,
): boolean => {
  const status = normalizeStatus(p.status);
  return (
    p.images.length > 0 &&
    p.photosShowBox === true &&
    p.boxCondition === "sealed" &&
    p.stockCount === 1 &&
    (status === "in" || status === "low") &&
    !noPrice(p)
  );
};
