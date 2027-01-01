/** A text with its free-shipping amount, or without that part (see freeShipping.js). */
export declare function fillFreeShipping(
  text: string,
  /** The amount as shoppers read it ("$75"); null when the shop offers no free shipping. */
  amount: string | null,
): string;
