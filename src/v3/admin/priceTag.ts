/** The words before the price in Gleamshelf's lookup detail (gleamshelf apps/local/src/chainsetup.ts PRICE_TAG): change both together. */
const PRICE_TAG = "Price tag on the box:";

/** Always the last sentence, with cents and at most four digits of dollars: anything else is a misreading, not a price. */
const TAG_PRICE = new RegExp(`(?:^|\\s)${PRICE_TAG} \\$(\\d{1,4}\\.\\d{2})\\.$`);

/** The price Gleamshelf read from the shop's own tag on the box, as typed in a price box ("40.00"); null when there is none to trust. */
export function priceFromTag(lookupDetail: string | null | undefined): string | null {
  const amount = TAG_PRICE.exec(lookupDetail ?? "")?.[1];
  return amount && Number(amount) > 0 ? amount : null;
}
